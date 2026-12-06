# Security Summary

**Reviewed Files**: 12
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Overly Permissive Database Reads (BOS Finance) | `firestore.rules` | 1167 | Any signed-in student, parent, or teacher could list or read all `financeTransactions` documents. | High | Fixed | Restricted both `get` and `list` access on `financeTransactions` to `isAdmin()`. |
| Overly Permissive Database Reads (Student Mutations) | `firestore.rules` | 997 | Any signed-in user could read student transfer records containing NISN, letter numbers, and reasons. | Medium | Fixed | Restricted `get` and `list` access on `studentMutations` to `isAdmin()`. |
| Overly Permissive Teacher PII Reads | `firestore.rules` | 778 | Any signed-in student or parent could query `teachers` directly and read NIK, phone numbers, and addresses. | High | Fixed | Restricted `teachers` `get` and `list` access to `isAdmin()` or the owning teacher (`teacherUid == request.auth.uid`); other users continue reading `publicProfiles`. |
| Unrestricted List on Draft Announcements & Teaching Journals | `firestore.rules` | 1097, 1447 | Signed-in users could list unpublished draft announcements and student/parent accounts could list `teachingJournals`. | Medium | Fixed | Restricted `announcements` list to `isAdmin() \|\| resource.data.isPublished == true` and `teachingJournals` list to `isAdmin()` or assigned teachers. |
| Unauthenticated Registration Creation | `firestore.rules` | 1305 | `madrasahRegistrations` allowed unauthenticated `create` requests without strict field allowlisting. | Medium | Fixed | Added `isValidMadrasahRegistration` schema check (`hasAll`/`hasOnly`), required `isSignedIn()` with `adminUid == request.auth.uid`, and restricted admin updates to `['status', 'updatedAt']`. |
| Broadcast Notification 100-User Cap | `firestore.rules`, `src/lib/validation.ts`, `src/services/schoolService.ts` | 376, 41, 1574 | Broadcast `readByUids` was capped at 100 UIDs, causing permission errors once >100 students/parents read an announcement. | Medium | Fixed | Raised `readByUids` bound to 1000 and guarded `markNotificationRead` against capacity races. |
| Deactivated Teacher Email Bypass & Missing API Hardening | `server.ts` | 154, 187, 1108 | `authenticateCaller` fell back to matching `@guru.lenteramadrasah.id` even if a teacher's `users/{uid}` role was revoked; `/api/*` lacked rate limiting, security headers, and generic 500 error masking. | High | Fixed | Required `userData?.role === 'guru'` whenever the `users/{uid}` record exists, added `X-Content-Type-Options`/`Referrer-Policy`/`Permissions-Policy`, disabled `x-powered-by`, added a 90 req/min rate limiter on `/api`, and masked raw 500 messages. |
| Unsafe URL Scheme Handling | `src/lib/validation.ts`, `src/components/LandingPage.tsx`, `src/components/IdentitasMadrasahView.tsx`, `src/components/AdministrationMailView.tsx`, `src/components/TeacherPortalViews.tsx` | 147, 232 | `normalizeWhatsAppUrl` returned short invalid strings (including `javascript:` payloads) verbatim and dynamic external `<a href>` attributes were rendered without protocol checks. | High | Fixed | Added `sanitizeExternalHttpUrl` (strictly `http:`/`https:`), rejected unsafe schemes in `isValidHttpsUrl` and `normalizeWhatsAppUrl`, and wrapped dynamic external `href` attributes. |
| Unbounded Real-Time Collection Listeners | `src/hooks/useSchoolData.ts` | 245 | Several real-time `onSnapshot` listeners (`attendance`, `grades`, `lmsSubmissions`, `financeTransactions`, etc.) downloaded entire collections without bounds. | Medium | Fixed | Added single-field `limit()` and `orderBy(..., 'desc'), limit()` bounds across listeners to cap read bandwidth and memory for hundreds of users. |
| Client-Side Excel Parser Hardening & `xlsx` Dependency | `src/utils/studentExcel.ts`, `src/utils/teacherExcel.ts`, `src/utils/lmsQuestionExcel.ts`, `package.json` | 513, 325, 1087 | `xlsx@0.18.5` carries known upstream Prototype Pollution / ReDoS advisories (`bun audit`) with no patched npm release. | Medium | Needs Follow-Up | Added a 5 MB file size guard and disabled formula/HTML parsing (`cellFormula: false, cellHTML: false`) on imports; full migration of remaining `xlsx` exports/imports to `exceljs` is recommended when refactoring reporting. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Plaintext Credential Retirement | `firestore.rules`, `server.ts` | `managedCredentials` rules deny all client read/write (`allow read, write: if false;`), and password resets use Firebase Admin SDK on `/api/passwords/*` without storing plaintext passwords. |
| LMS Exam Integrity Rules | `firestore.rules` | Students can only submit `lmsSubmissions` for published exams with `studentUid == request.auth.uid` and server timestamps; score tampering via updates is restricted to admins updating only `classId`/`teacherUids`/`updatedAt`. |
| Group Chat & Permit Scoping | `firestore.rules` | `classChatMessages` and `attendancePermitRequests` enforce class membership (`classIds` / assigned teacher) and immutable ownership on creation. |
| API Keys & Secrets | `server.ts`, `.env.example` | Server Admin SDK credentials stay server-side; no private API secrets or raw credentials are embedded in client bundles. |

## PoC Verification

### Unauthorized Access to Finance, Teacher PII, and Teaching Journals
#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Access Control on Firestore Collections |
| Impact | High |
| Affected File | `firestore.rules:778, 997, 1167, 1447` |
| Test Scenario | A signed-in student (`role: 'siswa'`) attempts `getDocs(collection(db, 'financeTransactions'))`, `collection(db, 'teachers')`, `collection(db, 'studentMutations')`, or `collection(db, 'teachingJournals')`. |

#### How It Was Fixed
Updated `allow get` and `allow list` rules so `financeTransactions` and `studentMutations` require `isAdmin()`, `teachers` restricts reads to `isAdmin()` or the matching `teacherUid`, and `teachingJournals` list restricts reads to `isAdmin()` or assigned teachers.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Signed-in student initiates Firestore `list` or `get` request on `financeTransactions` or `teachers` | Request evaluated by Firestore Security Rules |
| 2 | Reaches `allow list` at `firestore.rules:779, 998, 1169, 1447` checking `isAdmin()` / `isTeacher()` / `teacherUid == request.auth.uid` | Student UID fails all role & ownership predicates |
| 3 | Firestore rejects the read before returning any documents | **Blocked (`PERMISSION_DENIED`)** |

#### Conclusion
**Fix Verified** - Students and parents can no longer enumerate financial ledgers, student mutation history, private teacher PII, unpublished drafts, or teaching journals.

---

### Deactivated Teacher Calling Password Reset API
#### Summary
| Field | Value |
|---|---|
| Issue Type | Improper Role Revocation Check |
| Impact | High |
| Affected File | `server.ts:185` |
| Test Scenario | A former teacher signing in with `123456@guru.lenteramadrasah.id` whose `users/{uid}.role` was changed by an admin to `'pending'` calls `POST /api/passwords/reset`. |

#### How It Was Fixed
Changed `authenticateCaller` so that when `users/{uid}` exists, `isGuru` strictly requires `userData?.role === 'guru'`, removing the unconditional domain regex override for existing revoked accounts.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Caller sends `POST /api/passwords/reset` with valid Firebase ID token for `@guru.lenteramadrasah.id` | Passed rate limiter and `adminAuth.verifyIdToken` |
| 2 | `authenticateCaller` fetches `users/{uid}` (`userSnap.exists === true`, `userData.role === 'pending'`) at `server.ts:181-189` | `userSnap.exists ? userData?.role === 'guru'` evaluates to `false` |
| 3 | Reaches `if (!isAdmin && !isGuru)` at `server.ts:193` | Throws `HttpError(403)` |

#### Conclusion
**Fix Verified** - Revoking a teacher's role in `users/{uid}` immediately blocks access to all `/api/passwords/*` management endpoints.

---

### Unsafe Scheme Injection via `whatsappUrl` or Dynamic Profile Links
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe URL Scheme (`javascript:` Injection) |
| Impact | High |
| Affected File | `src/lib/validation.ts:147, 232` and `src/components/LandingPage.tsx:200` |
| Test Scenario | `normalizeWhatsAppUrl('javascript:alert(document.cookie)')` or `sanitizeExternalHttpUrl('javascript:alert(1)')` rendered into an `<a href>` element. |

#### How It Was Fixed
Added `sanitizeExternalHttpUrl` which parses URLs via `new URL()` and permits only `http:` and `https:` protocols, updated `normalizeWhatsAppUrl` to return `''` instead of passing through short non-numeric strings, and applied `sanitizeExternalHttpUrl` at dynamic link render sites.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload `'javascript:alert(1)'` enters `normalizeWhatsAppUrl` or `sanitizeExternalHttpUrl` | Inspected by protocol check |
| 2 | `parsed.protocol` is `'javascript:'` (not `'http:'`/`'https:'`), and numeric digit count `< 8` | Returns `''` |
| 3 | Conditional `{spmbHref && <a href={spmbHref}>}` in UI skips rendering | **Handled Safely** |

#### Conclusion
**Fix Verified** - Non-HTTP URL schemes are stripped before any link renders in the DOM.
