import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Crown,
  Globe,
  Lock,
  LogOut,
  MessageSquare,
  Plus,
  Search,
  Send,
  Settings2,
  Shield,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { LIMITS } from '../lib/validation';
import {
  assignClassLeader,
  clearStudentGroupMessages,
  createStudentChatGroup,
  deleteStudentChatGroup,
  deleteStudentGroupMessage,
  joinStudentChatGroup,
  leaveStudentChatGroup,
  sendStudentGroupMessage,
  updateStudentChatGroupSettings,
} from '../services/chatAndPermitService';
import {
  StudentChatGroupRecord,
  StudentGroupCategory,
  StudentGroupMessageRecord,
} from '../types/chatAndPermit';
import { PublicProfile, SchoolClass, StudentRecord } from '../types/school';
import { isExternalSoundEnabled, playNotificationChime, setExternalSoundEnabled } from '../utils/externalNotifications';

const GROUP_CATEGORIES: StudentGroupCategory[] = [
  'Belajar Bersama',
  'Tugas Kelompok',
  'Diskusi Kelas',
  'Ekstrakurikuler',
  'Lainnya',
];

const CATEGORY_BADGE_STYLES: Record<StudentGroupCategory, string> = {
  'Belajar Bersama': 'bg-emerald-50 text-[#064E3B] border-emerald-200',
  'Tugas Kelompok': 'bg-amber-50 text-amber-800 border-amber-200',
  'Diskusi Kelas': 'bg-sky-50 text-sky-800 border-sky-200',
  Ekstrakurikuler: 'bg-violet-50 text-violet-800 border-violet-200',
  Lainnya: 'bg-slate-100 text-slate-700 border-slate-200',
};

export interface StudentChatGroupsViewProps {
  classes: SchoolClass[];
  students?: StudentRecord[];
  publicProfiles: PublicProfile[];
  lockedClassId?: string;
  isAdmin?: boolean;
  canTeach?: boolean;
  canManageClassLeader?: boolean;
}

export function StudentChatGroupsView({
  classes,
  students = [],
  publicProfiles,
  lockedClassId,
  isAdmin = false,
  canTeach = false,
  canManageClassLeader = false,
}: StudentChatGroupsViewProps) {
  const { firebaseUser, profile } = useAuth();
  const uid = firebaseUser?.uid || '';

  const [selectedClassId, setSelectedClassId] = useState<string>(() => lockedClassId || '');
  const [groups, setGroups] = useState<StudentChatGroupRecord[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [groupSearch, setGroupSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | StudentGroupCategory>('Semua');

  // Messages state
  const [messages, setMessages] = useState<StudentGroupMessageRecord[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(() => isExternalSoundEnabled());
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const initialMsgLoadedGroupRef = useRef<string | null>(null);
  const knownMsgIdsRef = useRef<Set<string>>(new Set());

  // Feedback state
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create group modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createCategory, setCreateCategory] = useState<StudentGroupCategory>('Belajar Bersama');
  const [createDescription, setCreateDescription] = useState('');
  const [createOpenToClass, setCreateOpenToClass] = useState(true);
  const [createMemberUids, setCreateMemberUids] = useState<string[]>([]);
  const [createMemberSearch, setCreateMemberSearch] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Manage group modal (Ketua Kelas / Group Leader / Wali Kelas / Admin)
  const [showManageModal, setShowManageModal] = useState(false);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<StudentGroupCategory>('Belajar Bersama');
  const [editDescription, setEditDescription] = useState('');
  const [editOpenToClass, setEditOpenToClass] = useState(true);
  const [editLocked, setEditLocked] = useState(false);
  const [editMemberUids, setEditMemberUids] = useState<string[]>([]);
  const [editLeaderUids, setEditLeaderUids] = useState<string[]>([]);
  const [manageMemberSearch, setManageMemberSearch] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const [deletingGroup, setDeletingGroup] = useState(false);
  const [confirmClearMessages, setConfirmClearMessages] = useState(false);
  const [clearingMessages, setClearingMessages] = useState(false);

  // Joining / leaving state
  const [membershipBusyId, setMembershipBusyId] = useState<string | null>(null);

  // Class leader appointment state (Guru / Admin)
  const [draftLeaderStudentId, setDraftLeaderStudentId] = useState<string>('');
  const [savingLeader, setSavingLeader] = useState(false);

  useEffect(() => {
    if (lockedClassId) {
      setSelectedClassId(lockedClassId);
      return;
    }
    if (classes.length > 0 && !classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(classes[0].id);
    }
  }, [lockedClassId, classes, selectedClassId]);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );

  useEffect(() => {
    setDraftLeaderStudentId(activeClass?.classLeaderStudentId || '');
  }, [activeClass?.id, activeClass?.classLeaderStudentId]);

  const isOfficialClassLeader = Boolean(
    uid && activeClass?.classLeaderUid && activeClass.classLeaderUid === uid
  );

  const isAssignedTeacher = useMemo(() => {
    if (!canTeach || !activeClass || !uid) return false;
    return (
      activeClass.homeroomTeacherUid === uid ||
      (profile?.classIds || []).includes(activeClass.id)
    );
  }, [canTeach, activeClass, uid, profile?.classIds]);

  // Subscribe to studentChatGroups scoped by activeClassId (or all if Admin)
  useEffect(() => {
    if (!firebaseUser || !profile || !selectedClassId) {
      setGroups([]);
      return;
    }

    const groupsQuery = isAdmin
      ? query(collection(db, 'studentChatGroups'), where('classId', '==', selectedClassId), limit(150))
      : query(collection(db, 'studentChatGroups'), where('classId', '==', selectedClassId), limit(150));

    const unsub = onSnapshot(
      groupsQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ ...(d.data() as StudentChatGroupRecord), id: d.id }))
          .sort((a, b) => {
            const ta = a.updatedAt?.toMillis ? a.updatedAt.toMillis() : a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
            const tb = b.updatedAt?.toMillis ? b.updatedAt.toMillis() : b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
            if (tb !== ta) return tb - ta;
            return a.groupName.localeCompare(b.groupName, 'id-ID');
          });
        setGroups(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'studentChatGroups')
    );

    return () => unsub();
  }, [firebaseUser, profile, selectedClassId, isAdmin]);

  // Visible groups: Admin / Assigned Teacher / Official Ketua Kelas see all groups in class;
  // Regular students see groups they are member/leader/creator of + open groups in class
  const visibleGroups = useMemo(() => {
    const canSeeAllInClass = isAdmin || isAssignedTeacher || isOfficialClassLeader;
    const q = groupSearch.trim().toLowerCase();

    return groups.filter((g) => {
      const isMemberOrLead =
        g.creatorUid === uid || g.leaderUids.includes(uid) || g.memberUids.includes(uid);
      if (!canSeeAllInClass && !isMemberOrLead && !g.isOpenToClass) {
        return false;
      }
      if (categoryFilter !== 'Semua' && g.category !== categoryFilter) {
        return false;
      }
      if (q) {
        const haystack = `${g.groupName} ${g.description} ${g.category} ${g.creatorName}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [groups, isAdmin, isAssignedTeacher, isOfficialClassLeader, uid, groupSearch, categoryFilter]);

  useEffect(() => {
    if (visibleGroups.length === 0) {
      setSelectedGroupId('');
      return;
    }
    if (!visibleGroups.some((g) => g.id === selectedGroupId)) {
      setSelectedGroupId(visibleGroups[0].id);
    }
  }, [visibleGroups, selectedGroupId]);

  const selectedGroup = useMemo(
    () => visibleGroups.find((g) => g.id === selectedGroupId) || null,
    [visibleGroups, selectedGroupId]
  );

  const canManageSelectedGroup = useMemo(() => {
    if (!selectedGroup || !uid) return false;
    return Boolean(
      isAdmin ||
        isAssignedTeacher ||
        isOfficialClassLeader ||
        selectedGroup.creatorUid === uid ||
        selectedGroup.leaderUids.includes(uid)
    );
  }, [selectedGroup, uid, isAdmin, isAssignedTeacher, isOfficialClassLeader]);

  const isMemberOfSelectedGroup = useMemo(() => {
    if (!selectedGroup || !uid) return false;
    return (
      selectedGroup.memberUids.includes(uid) ||
      selectedGroup.leaderUids.includes(uid) ||
      selectedGroup.creatorUid === uid
    );
  }, [selectedGroup, uid]);

  const canReadSelectedMessages = Boolean(selectedGroup && (canManageSelectedGroup || isMemberOfSelectedGroup));

  const canSendInSelectedGroup = Boolean(
    selectedGroup &&
      (canManageSelectedGroup || (isMemberOfSelectedGroup && !selectedGroup.isLocked))
  );

  // Subscribe to messages for selected group when allowed
  useEffect(() => {
    if (!selectedGroup || !canReadSelectedMessages) {
      setMessages([]);
      initialMsgLoadedGroupRef.current = null;
      knownMsgIdsRef.current.clear();
      return;
    }

    const groupId = selectedGroup.id;
    initialMsgLoadedGroupRef.current = null;
    knownMsgIdsRef.current.clear();
    setConfirmDeleteMsgId(null);

    const msgsQuery = query(
      collection(db, 'studentChatGroups', groupId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(150)
    );

    const unsub = onSnapshot(
      msgsQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ ...(d.data() as StudentGroupMessageRecord), id: d.id }))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
            if (ta !== tb) return ta - tb;
            return a.id.localeCompare(b.id);
          });

        if (initialMsgLoadedGroupRef.current !== groupId) {
          initialMsgLoadedGroupRef.current = groupId;
          knownMsgIdsRef.current = new Set(rows.map((r) => r.id));
        } else {
          let hasIncomingFromOthers = false;
          for (const r of rows) {
            if (!knownMsgIdsRef.current.has(r.id)) {
              knownMsgIdsRef.current.add(r.id);
              if (r.senderUid !== uid) {
                hasIncomingFromOthers = true;
              }
            }
          }
          if (hasIncomingFromOthers && soundEnabled) {
            playNotificationChime('default');
          }
        }

        setMessages(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `studentChatGroups/${groupId}/messages`)
    );

    return () => unsub();
  }, [selectedGroup, canReadSelectedMessages, uid, soundEnabled]);

  useEffect(() => {
    if (messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, selectedGroupId]);

  // Student candidates from publicProfiles (roleLabel === 'Siswa')
  const { sameClassStudentProfiles, otherStudentProfiles } = useMemo(() => {
    const classNameLower = (activeClass?.name || '').trim().toLowerCase();
    const allSiswa = publicProfiles
      .filter((p) => p.isPublic && p.roleLabel === 'Siswa')
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'id-ID'));

    const same: PublicProfile[] = [];
    const others: PublicProfile[] = [];
    for (const p of allSiswa) {
      const dept = (p.departmentOrClass || '').trim().toLowerCase();
      if (classNameLower && dept === classNameLower) {
        same.push(p);
      } else {
        others.push(p);
      }
    }
    return { sameClassStudentProfiles: same, otherStudentProfiles: others };
  }, [publicProfiles, activeClass?.name]);

  // Students of active class (available to Admin & Teachers when appointing Ketua Kelas)
  const classStudentsList = useMemo(() => {
    if (!activeClass) return [];
    return students
      .filter((s) => s.classId === activeClass.id && (!s.status || s.status === 'Aktif'))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'id-ID'));
  }, [students, activeClass]);

  // UID -> displayName lookup
  const displayNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of publicProfiles) {
      if (p.uid && p.displayName) map.set(p.uid, p.displayName);
    }
    for (const s of students) {
      if (s.studentUid && s.fullName) map.set(s.studentUid, s.fullName);
    }
    if (activeClass?.classLeaderUid && activeClass.classLeaderName) {
      map.set(activeClass.classLeaderUid, activeClass.classLeaderName);
    }
    if (uid && profile?.displayName) {
      map.set(uid, profile.displayName);
    }
    return map;
  }, [publicProfiles, students, activeClass?.classLeaderUid, activeClass?.classLeaderName, uid, profile?.displayName]);

  const resolveMemberName = (memberUid: string, fallback?: string) =>
    displayNameMap.get(memberUid) || fallback || 'Siswa Madrasah';

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setExternalSoundEnabled(next);
    if (next) playNotificationChime('default');
  };

  const handleOpenCreateModal = () => {
    setCreateName('');
    setCreateCategory('Belajar Bersama');
    setCreateDescription('');
    setCreateOpenToClass(true);
    // Auto-include class leader if one exists and isn't the creator, as convenience? No, leave optional unless user checks
    setCreateMemberUids([]);
    setCreateMemberSearch('');
    setFeedback(null);
    setShowCreateModal(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile || !activeClass) return;
    const cleanName = createName.trim();
    if (cleanName.length < 2) {
      setFeedback({ type: 'error', text: 'Nama grup minimal 2 karakter.' });
      return;
    }

    setCreatingGroup(true);
    setFeedback(null);
    try {
      const createdId = await createStudentChatGroup({
        classId: activeClass.id,
        className: activeClass.name,
        groupName: cleanName,
        description: createDescription.trim(),
        category: createCategory,
        creatorUid: firebaseUser.uid,
        creatorName: profile.displayName || 'Siswa',
        initialMemberUids: createMemberUids,
        isOpenToClass: createOpenToClass,
      });
      setShowCreateModal(false);
      if (createdId) {
        setSelectedGroupId(createdId);
      }
      setFeedback({
        type: 'success',
        text: `Grup chat "${cleanName}" berhasil dibuat di Kelas ${activeClass.name}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat grup chat siswa.',
      });
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleOpenManageModal = () => {
    if (!selectedGroup) return;
    setEditName(selectedGroup.groupName);
    setEditCategory(selectedGroup.category);
    setEditDescription(selectedGroup.description || '');
    setEditOpenToClass(selectedGroup.isOpenToClass);
    setEditLocked(selectedGroup.isLocked);
    setEditMemberUids([...selectedGroup.memberUids]);
    setEditLeaderUids([...selectedGroup.leaderUids]);
    setManageMemberSearch('');
    setConfirmDeleteGroup(false);
    setConfirmClearMessages(false);
    setShowManageModal(true);
  };

  const handleSaveManageSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    if (editName.trim().length < 2) {
      setFeedback({ type: 'error', text: 'Nama grup minimal 2 karakter.' });
      return;
    }
    setSavingSettings(true);
    setFeedback(null);
    try {
      await updateStudentChatGroupSettings({
        group: selectedGroup,
        groupName: editName.trim(),
        description: editDescription.trim(),
        category: editCategory,
        leaderUids: editLeaderUids,
        memberUids: editMemberUids,
        isOpenToClass: editOpenToClass,
        isLocked: editLocked,
      });
      setShowManageModal(false);
      setFeedback({
        type: 'success',
        text: `Pengaturan grup "${editName.trim()}" berhasil diperbarui.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan grup.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleQuickToggleLock = async () => {
    if (!selectedGroup || !canManageSelectedGroup) return;
    setFeedback(null);
    try {
      await updateStudentChatGroupSettings({
        group: selectedGroup,
        groupName: selectedGroup.groupName,
        description: selectedGroup.description,
        category: selectedGroup.category,
        leaderUids: selectedGroup.leaderUids,
        memberUids: selectedGroup.memberUids,
        isOpenToClass: selectedGroup.isOpenToClass,
        isLocked: !selectedGroup.isLocked,
      });
      setFeedback({
        type: 'success',
        text: !selectedGroup.isLocked
          ? `Mode Tertib diaktifkan pada "${selectedGroup.groupName}". Hanya Ketua Kelas, pengelola grup, & guru yang bisa mengirim pesan.`
          : `Mode Tertib dibuka kembali pada "${selectedGroup.groupName}". Semua anggota bisa berdiskusi.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengubah status kunci obrolan.',
      });
    }
  };

  const handleJoinGroup = async (group: StudentChatGroupRecord) => {
    if (!uid) return;
    setMembershipBusyId(group.id);
    setFeedback(null);
    try {
      await joinStudentChatGroup(group, uid);
      setSelectedGroupId(group.id);
      setFeedback({
        type: 'success',
        text: `Anda berhasil bergabung ke grup "${group.groupName}".`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal bergabung ke grup.',
      });
    } finally {
      setMembershipBusyId(null);
    }
  };

  const handleLeaveGroup = async (group: StudentChatGroupRecord) => {
    if (!uid) return;
    setMembershipBusyId(group.id);
    setFeedback(null);
    try {
      await leaveStudentChatGroup(group, uid);
      setFeedback({
        type: 'success',
        text: `Anda keluar dari grup "${group.groupName}".`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal keluar dari grup.',
      });
    } finally {
      setMembershipBusyId(null);
    }
  };

  const handleDeleteGroup = async () => {
    if (!selectedGroup) return;
    const deletedName = selectedGroup.groupName;
    setDeletingGroup(true);
    setFeedback(null);
    try {
      await deleteStudentChatGroup(selectedGroup.id);
      setShowManageModal(false);
      setConfirmDeleteGroup(false);
      setFeedback({
        type: 'success',
        text: `Grup "${deletedName}" beserta seluruh riwayat pesannya telah dibubarkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus grup chat.',
      });
    } finally {
      setDeletingGroup(false);
    }
  };

  const handleClearMessages = async () => {
    if (!selectedGroup || messages.length === 0) return;
    setClearingMessages(true);
    setFeedback(null);
    try {
      const count = await clearStudentGroupMessages(
        selectedGroup.id,
        messages.map((m) => m.id)
      );
      setConfirmClearMessages(false);
      setFeedback({
        type: 'success',
        text: `${count} pesan pada grup "${selectedGroup.groupName}" telah dibersihkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membersihkan pesan grup.',
      });
    } finally {
      setClearingMessages(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = chatInput.trim();
    if (!clean || !selectedGroup || !firebaseUser || !profile || !canSendInSelectedGroup) return;

    const senderRole: 'admin' | 'guru' | 'siswa' | 'ketua_kelas' = isAdmin
      ? 'admin'
      : canTeach
      ? 'guru'
      : isOfficialClassLeader
      ? 'ketua_kelas'
      : 'siswa';

    setSendingMsg(true);
    setFeedback(null);
    try {
      await sendStudentGroupMessage({
        groupId: selectedGroup.id,
        classId: selectedGroup.classId,
        senderUid: firebaseUser.uid,
        senderName: profile.displayName || 'Siswa',
        senderRole,
        message: clean,
      });
      setChatInput('');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim pesan ke grup.',
      });
    } finally {
      setSendingMsg(false);
    }
  };

  const handleDeleteSingleMessage = async (msg: StudentGroupMessageRecord) => {
    if (!selectedGroup) return;
    setDeletingMsgId(msg.id);
    setFeedback(null);
    try {
      await deleteStudentGroupMessage(selectedGroup.id, msg.id);
      setConfirmDeleteMsgId(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus pesan.',
      });
    } finally {
      setDeletingMsgId(null);
    }
  };

  const handleSaveClassLeader = async () => {
    if (!activeClass) return;
    const chosenStudent = classStudentsList.find((s) => s.id === draftLeaderStudentId) || null;
    if (draftLeaderStudentId && !chosenStudent) return;

    setSavingLeader(true);
    setFeedback(null);
    try {
      await assignClassLeader({
        classId: activeClass.id,
        student: chosenStudent,
      });
      setFeedback({
        type: 'success',
        text: chosenStudent
          ? `${chosenStudent.fullName} resmi ditetapkan sebagai Ketua Kelas ${activeClass.name} dan dapat mengatur semua grup chat siswa di kelas ini.`
          : `Jabatan Ketua Kelas ${activeClass.name} telah dikosongkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menetapkan Ketua Kelas.',
      });
    } finally {
      setSavingLeader(false);
    }
  };

  const toggleCreateMember = (memberUid: string) => {
    setCreateMemberUids((prev) =>
      prev.includes(memberUid) ? prev.filter((id) => id !== memberUid) : [...prev, memberUid]
    );
  };

  const toggleManageMember = (memberUid: string) => {
    setEditMemberUids((prev) => {
      if (prev.includes(memberUid)) {
        // Prevent removing creator or sole member
        if (selectedGroup?.creatorUid === memberUid) return prev;
        const next = prev.filter((id) => id !== memberUid);
        if (next.length === 0) return prev;
        setEditLeaderUids((l) => l.filter((id) => id !== memberUid));
        return next;
      }
      return [...prev, memberUid];
    });
  };

  const toggleManageLeader = (memberUid: string) => {
    if (selectedGroup?.creatorUid === memberUid) return; // creator remains leader
    setEditLeaderUids((prev) => {
      if (prev.includes(memberUid)) {
        const next = prev.filter((id) => id !== memberUid);
        return next.length > 0 ? next : prev;
      }
      // Ensure promoted member is also in memberUids
      setEditMemberUids((m) => (m.includes(memberUid) ? m : [...m, memberUid]));
      return [...prev, memberUid];
    });
  };

  const renderMemberPickerList = (
    selectedUids: string[],
    onToggleMember: (memberUid: string) => void,
    searchStr: string,
    mode: 'create' | 'manage'
  ) => {
    const q = searchStr.trim().toLowerCase();
    const filterFn = (p: PublicProfile) =>
      p.uid !== uid &&
      (!q ||
        p.displayName.toLowerCase().includes(q) ||
        (p.departmentOrClass || '').toLowerCase().includes(q));

    const sameFiltered = sameClassStudentProfiles.filter(filterFn);
    const otherFiltered = otherStudentProfiles.filter(filterFn);

    if (sameFiltered.length === 0 && otherFiltered.length === 0) {
      return (
        <p className="text-xs text-[#5C6660] py-4 text-center">
          Tidak ditemukan akun siswa lain yang sesuai pencarian. Pastikan teman sekelas sudah memiliki akun login NISN aktif.
        </p>
      );
    }

    const renderRow = (p: PublicProfile) => {
      const checked = selectedUids.includes(p.uid);
      const isLeader = mode === 'manage' && editLeaderUids.includes(p.uid);
      const isCreator = mode === 'manage' && selectedGroup?.creatorUid === p.uid;
      const isKetua = activeClass?.classLeaderUid === p.uid;

      return (
        <div
          key={p.uid}
          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs transition-colors ${
            checked ? 'bg-emerald-50/80 border-emerald-300' : 'bg-white border-[#EAE6DB]'
          }`}
        >
          <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
            <input
              type="checkbox"
              checked={checked}
              disabled={isCreator}
              onChange={() => onToggleMember(p.uid)}
              className="rounded border-slate-300 text-[#064E3B] focus:ring-[#064E3B]"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold text-[#111C18] truncate">{p.displayName}</span>
                {isKetua && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                    <Crown className="w-2.5 h-2.5" />
                    Ketua Kelas
                  </span>
                )}
              </div>
              <span className="text-[11px] text-[#5C6660]">
                Kelas {p.departmentOrClass || '-'}
              </span>
            </div>
          </label>

          {mode === 'manage' && checked && (
            <button
              type="button"
              disabled={isCreator}
              onClick={() => toggleManageLeader(p.uid)}
              title={
                isCreator
                  ? 'Pembuat grup otomatis menjadi pengelola'
                  : isLeader
                  ? 'Turunkan dari pengurus grup'
                  : 'Jadikan co-admin / pengurus grup'
              }
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors shrink-0 ${
                isCreator
                  ? 'bg-[#064E3B] text-[#F3D88B] border-[#064E3B] cursor-default'
                  : isLeader
                  ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200 cursor-pointer'
                  : 'bg-white text-[#5C6660] border-[#D4CFC2] hover:bg-[#F5F3EC] cursor-pointer'
              }`}
            >
              <Shield className="w-3 h-3" />
              <span>{isCreator ? 'Pembuat' : isLeader ? 'Pengurus' : '+ Pengurus'}</span>
            </button>
          )}
        </div>
      );
    };

    return (
      <div className="space-y-3 max-h-52 overflow-y-auto pr-1">
        {sameFiltered.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-[#064E3B] uppercase tracking-wide">
              Siswa Kelas {activeClass?.name} ({sameFiltered.length})
            </p>
            <div className="space-y-1.5">{sameFiltered.map(renderRow)}</div>
          </div>
        )}

        {otherFiltered.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-[#5C6660] uppercase tracking-wide">
              Siswa Lainnya di Madrasah ({otherFiltered.length})
            </p>
            <div className="space-y-1.5">{otherFiltered.map(renderRow)}</div>
          </div>
        )}
      </div>
    );
  };

  if (classes.length === 0) {
    return (
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-10 text-center">
        <Users className="w-10 h-10 text-[#064E3B] mx-auto mb-3" />
        <h3 className="font-display text-lg font-bold text-[#111C18]">
          Belum Ada Kelas Terdaftar
        </h3>
        <p className="text-xs text-[#5C6660] mt-1 max-w-md mx-auto">
          Kelas madrasah harus terdaftar terlebih dahulu sebelum grup chat siswa dapat dibuat.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Banner: Class Selector + Official Ketua Kelas Status + Create Button */}
      <div className="bg-[#062C21] bg-madrasah-lattice-dark border border-[#144D3C] rounded-2xl p-5 sm:p-6 text-[#FAF8F2] space-y-4 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0B3A2C] text-[#F3D88B] text-xs font-semibold border border-[#1E634E]">
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Grup Chat Siswa · Kelas {activeClass?.name || '-'}</span>
              </span>

              {activeClass?.classLeaderName ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-400/20 text-[#F3D88B] text-xs font-semibold border border-amber-300/40">
                  <Crown className="w-3.5 h-3.5" />
                  <span>Ketua Kelas: {activeClass.classLeaderName}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/10 text-[#C6DDD4] text-xs font-medium border border-white/15">
                  <Crown className="w-3.5 h-3.5 opacity-70" />
                  <span>Ketua Kelas belum ditetapkan</span>
                </span>
              )}

              {isOfficialClassLeader && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-500/25 text-emerald-200 text-xs font-bold border border-emerald-400/40">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Anda Ketua Kelas (Hak Penuh Pengaturan Grup)</span>
                </span>
              )}
            </div>

            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#FAF8F2]">
              Komunitas &amp; Grup Belajar Siswa
            </h2>
            <p className="text-xs sm:text-sm text-[#C6DDD4] max-w-2xl">
              Siswa dapat membuat grup belajar, diskusi tugas kelompok, maupun kegiatan kelas. Ketua Kelas berwenang mengatur anggota, mengaktifkan Mode Tertib, dan menertibkan obrolan kelas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!lockedClassId && classes.length > 1 && (
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                aria-label="Pilih Kelas"
                className="px-3.5 py-2.5 rounded-xl border border-[#22624E] bg-[#0B3A2C] text-xs sm:text-sm font-semibold text-[#FAF8F2] focus:outline-none focus:ring-2 focus:ring-[#D4A74A]"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kelas {c.name} {c.classLeaderName ? `· Ketua: ${c.classLeaderName}` : ''}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handleOpenCreateModal}
              disabled={!activeClass}
              className="click-scale inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#D4A74A] hover:bg-[#C2963B] text-[#062C21] text-xs sm:text-sm font-bold transition-colors shadow-sm cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Grup Chat Baru</span>
            </button>
          </div>
        </div>

        {/* Class Leader Management Bar for Teachers & Admin */}
        {canManageClassLeader && activeClass && (
          <div className="pt-4 border-t border-white/15 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
                <Crown className="w-4 h-4 text-[#F3D88B]" />
              </div>
              <div>
                <p className="text-xs font-bold text-[#FAF8F2]">
                  Penetapan Ketua Kelas {activeClass.name}
                </p>
                <p className="text-[11px] text-[#C6DDD4]">
                  Pilih siswa aktif berakun NISN sebagai Ketua Kelas agar dapat mengelola semua grup chat siswa di kelas ini.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                value={draftLeaderStudentId}
                onChange={(e) => setDraftLeaderStudentId(e.target.value)}
                aria-label={`Pilih Ketua Kelas ${activeClass.name}`}
                className="px-3 py-2 rounded-lg border border-[#22624E] bg-[#0B3A2C] text-xs text-[#FAF8F2] min-w-[230px] focus:outline-none focus:ring-2 focus:ring-[#D4A74A]"
              >
                <option value="">-- Belum Ada Ketua Kelas --</option>
                {classStudentsList.map((stu) => (
                  <option key={stu.id} value={stu.id}>
                    {stu.fullName} {stu.studentUid ? '(Akun NISN Aktif)' : '(Belum Aktivasi NISN)'}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={savingLeader}
                onClick={() => void handleSaveClassLeader()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>{savingLeader ? 'Menyimpan...' : 'Simpan Ketua Kelas'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs sm:text-sm flex items-start justify-between gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-[#E4EFE9] border-[#B8D5C6] text-[#064E3B]'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current/70 hover:text-current cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Split Workspace: Left Group Directory, Right Chat & Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Sidebar: List of Student Groups */}
        <div className="lg:col-span-4 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-[#3A4540] uppercase tracking-wider">
              Daftar Grup Siswa ({visibleGroups.length})
            </h3>
            {isOfficialClassLeader && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                Mode Ketua Kelas
              </span>
            )}
          </div>

          <div className="space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#7A847E] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
                placeholder="Cari grup belajar atau diskusi..."
                className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'Semua' | StudentGroupCategory)}
              className="w-full px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
            >
              <option value="Semua">Semua Kategori Grup</option>
              {GROUP_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2 max-h-[470px] overflow-y-auto pr-1">
            {visibleGroups.length === 0 ? (
              <div className="py-8 px-4 text-center border border-dashed border-[#D4CFC2] rounded-xl bg-white/60 space-y-2">
                <BookOpen className="w-8 h-8 text-[#064E3B]/60 mx-auto" />
                <p className="text-xs font-semibold text-[#111C18]">
                  Belum ada grup chat siswa di Kelas {activeClass?.name}
                </p>
                <p className="text-[11px] text-[#5C6660]">
                  Klik tombol &ldquo;Buat Grup Chat Baru&rdquo; di atas untuk memulai grup belajar atau diskusi kelompok.
                </p>
              </div>
            ) : (
              visibleGroups.map((g) => {
                const isSelected = g.id === selectedGroupId;
                const isMember =
                  g.creatorUid === uid || g.leaderUids.includes(uid) || g.memberUids.includes(uid);
                const canModerateThis =
                  isAdmin ||
                  isAssignedTeacher ||
                  isOfficialClassLeader ||
                  g.creatorUid === uid ||
                  g.leaderUids.includes(uid);

                return (
                  <div
                    key={g.id}
                    onClick={() => setSelectedGroupId(g.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedGroupId(g.id);
                      }
                    }}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer space-y-2 ${
                      isSelected
                        ? 'bg-[#064E3B] text-[#FAF8F2] border-[#064E3B] shadow-xs'
                        : 'bg-white text-[#111C18] border-[#D4CFC2] hover:bg-[#F5F3EC]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm truncate">{g.groupName}</p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                              isSelected
                                ? 'bg-white/15 text-[#F3D88B] border-white/20'
                                : CATEGORY_BADGE_STYLES[g.category]
                            }`}
                          >
                            {g.category}
                          </span>
                          {g.isLocked && (
                            <span
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                isSelected
                                  ? 'bg-amber-400/20 text-[#F3D88B]'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              <Lock className="w-2.5 h-2.5" />
                              Tertib
                            </span>
                          )}
                          {!g.isOpenToClass && (
                            <span
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                isSelected
                                  ? 'bg-white/10 text-[#C6DDD4]'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              Privat
                            </span>
                          )}
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-mono tabular-nums shrink-0 ${
                          isSelected ? 'text-[#C6DDD4]' : 'text-[#5C6660]'
                        }`}
                      >
                        <Users className="w-3 h-3" />
                        {g.memberUids.length}
                      </span>
                    </div>

                    {g.description && (
                      <p
                        className={`text-[11px] line-clamp-2 ${
                          isSelected ? 'text-[#C6DDD4]' : 'text-[#5C6660]'
                        }`}
                      >
                        {g.description}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1 text-[10px]">
                      <span className={isSelected ? 'text-[#A8C6BB]' : 'text-[#6B746E]'}>
                        Dibuat oleh {g.creatorName}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {canModerateThis && (
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              isSelected
                                ? 'bg-[#D4A74A] text-[#062C21]'
                                : 'bg-emerald-50 text-[#064E3B] border border-emerald-200'
                            }`}
                          >
                            {isOfficialClassLeader ? 'Ketua Kelas' : 'Pengelola'}
                          </span>
                        )}
                        {!isMember && g.isOpenToClass && (
                          <button
                            type="button"
                            disabled={membershipBusyId === g.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleJoinGroup(g);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#D4A74A] text-[#062C21] font-bold hover:bg-[#DFB763] cursor-pointer disabled:opacity-50"
                          >
                            <UserPlus className="w-2.5 h-2.5" />
                            <span>{membershipBusyId === g.id ? '...' : 'Gabung'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Panel: Selected Group Chat Room */}
        <div className="lg:col-span-8 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden flex flex-col h-[600px]">
          {!selectedGroup ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center text-[#5C6660] space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#062C21] text-[#F3D88B] flex items-center justify-center">
                <MessageSquare className="w-6 h-6" />
              </div>
              <div>
                <p className="font-display text-base font-bold text-[#111C18]">
                  Pilih atau Buat Grup Chat Siswa
                </p>
                <p className="text-xs text-[#5C6660] mt-1 max-w-md">
                  Buat grup belajar bersama teman sekelas. Ketua Kelas memiliki hak penuh untuk mengatur anggota, pengurus, dan ketertiban grup.
                </p>
              </div>
              <button
                type="button"
                onClick={handleOpenCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#F3D88B]" />
                <span>Buat Grup Chat Pertama</span>
              </button>
            </div>
          ) : (
            <>
              {/* Group Room Header */}
              <div className="px-5 py-3.5 bg-[#F5F3EC] border-b border-[#EAE6DB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display font-bold text-base text-[#111C18] truncate">
                      {selectedGroup.groupName}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                        CATEGORY_BADGE_STYLES[selectedGroup.category]
                      }`}
                    >
                      {selectedGroup.category}
                    </span>
                    {selectedGroup.isOpenToClass ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#D4CFC2] text-[10px] font-medium text-[#3A4540]">
                        <Globe className="w-2.5 h-2.5 text-[#064E3B]" />
                        Terbuka Sekelas
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-medium text-slate-700">
                        <Lock className="w-2.5 h-2.5" />
                        Grup Privat
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#5C6660] mt-0.5 truncate">
                    {selectedGroup.description || `${selectedGroup.memberUids.length} anggota di Kelas ${selectedGroup.className}`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleSound}
                    title={soundEnabled ? 'Suara pesan aktif' : 'Suara pesan senyap'}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      soundEnabled
                        ? 'bg-white border-[#D4CFC2] text-[#064E3B]'
                        : 'bg-[#EAE6DB] border-[#D4CFC2] text-[#5C6660]'
                    }`}
                  >
                    {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    <span>{soundEnabled ? 'Suara' : 'Senyap'}</span>
                  </button>

                  {canManageSelectedGroup && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleQuickToggleLock()}
                        title={
                          selectedGroup.isLocked
                            ? 'Buka kunci obrolan agar semua anggota bisa mengirim pesan'
                            : 'Aktifkan Mode Tertib (hanya Ketua Kelas / Pengelola / Guru yang bisa mengirim pesan)'
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                          selectedGroup.isLocked
                            ? 'bg-amber-100 border-amber-300 text-amber-900'
                            : 'bg-white border-[#D4CFC2] text-[#3A4540] hover:bg-[#FAF8F2]'
                        }`}
                      >
                        {selectedGroup.isLocked ? (
                          <Unlock className="w-3.5 h-3.5" />
                        ) : (
                          <Lock className="w-3.5 h-3.5" />
                        )}
                        <span>{selectedGroup.isLocked ? 'Buka Kunci' : 'Mode Tertib'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleOpenManageModal}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
                      >
                        <Settings2 className="w-3.5 h-3.5 text-[#F3D88B]" />
                        <span>Atur Grup</span>
                      </button>
                    </>
                  )}

                  {!canManageSelectedGroup && isMemberOfSelectedGroup && selectedGroup.memberUids.length > 1 && (
                    <button
                      type="button"
                      disabled={membershipBusyId === selectedGroup.id}
                      onClick={() => void handleLeaveGroup(selectedGroup)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 cursor-pointer disabled:opacity-50"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Keluar Grup</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Member Roster Strip */}
              <div className="px-4 py-2 bg-[#FAF9F5] border-b border-[#EAE6DB] flex items-center gap-2 overflow-x-auto text-[11px]">
                <span className="font-semibold text-[#5C6660] shrink-0">
                  Anggota ({selectedGroup.memberUids.length}):
                </span>
                <div className="flex items-center gap-1.5">
                  {selectedGroup.memberUids.slice(0, 12).map((mUid) => {
                    const isKetua = activeClass?.classLeaderUid === mUid;
                    const isLead = selectedGroup.leaderUids.includes(mUid);
                    return (
                      <span
                        key={mUid}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border whitespace-nowrap ${
                          isKetua
                            ? 'bg-amber-50 border-amber-300 text-amber-900 font-semibold'
                            : isLead
                            ? 'bg-emerald-50 border-emerald-200 text-[#064E3B] font-semibold'
                            : 'bg-white border-[#DDD9CE] text-[#3A4540]'
                        }`}
                      >
                        {isKetua && <Crown className="w-2.5 h-2.5 text-amber-700" />}
                        {!isKetua && isLead && <Shield className="w-2.5 h-2.5 text-[#064E3B]" />}
                        <span>
                          {resolveMemberName(
                            mUid,
                            mUid === selectedGroup.creatorUid ? selectedGroup.creatorName : undefined
                          )}
                        </span>
                      </span>
                    );
                  })}
                  {selectedGroup.memberUids.length > 12 && (
                    <span className="text-[#5C6660] font-mono">
                      +{selectedGroup.memberUids.length - 12} lainnya
                    </span>
                  )}
                </div>
              </div>

              {/* Locked / Join Gate Banner or Messages Feed */}
              {!canReadSelectedMessages ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#FAFAF7] space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#064E3B] flex items-center justify-center">
                    <UserPlus className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="font-display text-base font-bold text-[#111C18]">
                      Anda Belum Bergabung di Grup &ldquo;{selectedGroup.groupName}&rdquo;
                    </p>
                    <p className="text-xs text-[#5C6660] mt-1 max-w-md">
                      {selectedGroup.isOpenToClass
                        ? 'Grup ini terbuka untuk teman sekelas. Klik Gabung Grup untuk mulai membaca dan berdiskusi bersama.'
                        : 'Grup ini bersifat privat. Minta Ketua Kelas atau pembuat grup untuk menambahkan Anda sebagai anggota.'}
                    </p>
                  </div>
                  {selectedGroup.isOpenToClass && (
                    <button
                      type="button"
                      disabled={membershipBusyId === selectedGroup.id}
                      onClick={() => void handleJoinGroup(selectedGroup)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#064E3B] text-[#FAF8F2] text-xs font-bold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                    >
                      <UserPlus className="w-4 h-4 text-[#F3D88B]" />
                      <span>{membershipBusyId === selectedGroup.id ? 'Memproses...' : 'Gabung Grup Sekarang'}</span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {selectedGroup.isLocked && (
                    <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5 shrink-0 text-amber-800" />
                      <span>
                        <strong>Mode Tertib Aktif:</strong> Saat ini hanya Ketua Kelas, pengurus grup, dan guru yang dapat mengirim pesan.
                      </span>
                    </div>
                  )}

                  <div className="flex-1 p-4 overflow-y-auto space-y-3.5 bg-[#FAFAF7]">
                    {messages.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-center p-6 text-[#5C6660]">
                        <MessageSquare className="w-10 h-10 text-[#D4A74A] mb-2" />
                        <p className="text-sm font-semibold text-[#111C18]">
                          Belum ada percakapan di grup ini
                        </p>
                        <p className="text-xs text-[#6B7280] mt-1 max-w-sm">
                          Mulai sapa teman sekelas atau bagikan materi diskusi kelompok di bawah ini.
                        </p>
                      </div>
                    ) : (
                      messages.map((msg) => {
                        const isMe = msg.senderUid === uid;
                        const canDelete = isMe || canManageSelectedGroup;
                        const isConfirming = confirmDeleteMsgId === msg.id;
                        const isDeleting = deletingMsgId === msg.id;
                        const timeLabel = msg.createdAt?.toDate
                          ? msg.createdAt.toDate().toLocaleTimeString('id-ID', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Baru saja';
                        const isSenderKetua =
                          msg.senderRole === 'ketua_kelas' ||
                          (activeClass?.classLeaderUid && activeClass.classLeaderUid === msg.senderUid);

                        return (
                          <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                            <div className="flex items-center gap-1.5 text-[11px] text-[#5C6660] mb-1 px-1">
                              <span className="font-semibold text-[#111C18]">{msg.senderName}</span>
                              {isSenderKetua ? (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                                  <Crown className="w-2.5 h-2.5" />
                                  Ketua Kelas
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.2 rounded bg-[#EAE6DB] text-[10px] font-medium capitalize text-[#3A4540]">
                                  {msg.senderRole}
                                </span>
                              )}
                              <span className="font-mono text-[10px] text-[#7A847E] tabular-nums">
                                {timeLabel}
                              </span>
                            </div>

                            <div className={`flex items-end gap-1.5 max-w-[88%] ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                              <div
                                className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed shadow-xs break-words ${
                                  isMe
                                    ? 'bg-[#064E3B] text-[#FAF8F2] rounded-tr-xs'
                                    : 'bg-white text-[#111C18] border border-[#D4CFC2] rounded-tl-xs'
                                }`}
                              >
                                {msg.message}
                              </div>

                              {canDelete && (
                                <div className="shrink-0 flex items-center">
                                  {isConfirming ? (
                                    <div className="inline-flex items-center gap-1 bg-red-50 border border-red-200 rounded-lg px-1.5 py-1">
                                      <button
                                        type="button"
                                        disabled={isDeleting}
                                        onClick={() => void handleDeleteSingleMessage(msg)}
                                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-700 text-white text-[10px] font-semibold hover:bg-red-800 cursor-pointer disabled:opacity-50"
                                      >
                                        <Check className="w-3 h-3" />
                                        <span>{isDeleting ? '...' : 'Hapus'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isDeleting}
                                        onClick={() => setConfirmDeleteMsgId(null)}
                                        className="px-1.5 py-0.5 rounded bg-white border border-red-200 text-red-800 text-[10px] font-semibold hover:bg-red-100 cursor-pointer"
                                      >
                                        Batal
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteMsgId(msg.id)}
                                      title="Hapus pesan ini"
                                      aria-label="Hapus pesan"
                                      className="p-1.5 rounded-lg text-[#7A847E] hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                    <div ref={messagesEndRef} />
                  </div>

                  {/* Message Input Bar */}
                  <form onSubmit={handleSendMessage} className="p-3 bg-white border-t border-[#EAE6DB] flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={LIMITS.STUDENT_GROUP_MSG_MAX}
                      disabled={!canSendInSelectedGroup || sendingMsg}
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder={
                        canSendInSelectedGroup
                          ? `Kirim pesan ke ${selectedGroup.groupName}...`
                          : 'Obrolan sedang dikunci oleh Ketua Kelas / Pengelola Grup'
                      }
                      className="flex-1 px-4 py-2.5 rounded-xl border border-[#D4CFC2] bg-[#FCFBF8] text-sm text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/25 focus:border-[#064E3B] disabled:bg-slate-100 disabled:text-slate-500"
                    />
                    <button
                      type="submit"
                      disabled={!canSendInSelectedGroup || !chatInput.trim() || sendingMsg}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#064E3B] text-[#FAF8F2] text-sm font-semibold hover:bg-[#04392B] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-4 h-4" />
                      <span>Kirim</span>
                    </button>
                  </form>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Create Student Chat Group Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowCreateModal(false)}
        >
          <div
            className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl w-full max-w-xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#062C21] text-[#FAF8F2] px-6 py-4 flex items-center justify-between border-b border-[#144D3C]">
              <div className="flex items-center gap-2.5">
                <MessageSquare className="w-5 h-5 text-[#F3D88B]" />
                <div>
                  <h3 className="font-display text-base font-bold">
                    Buat Grup Chat Siswa Baru
                  </h3>
                  <p className="text-[11px] text-[#C6DDD4]">
                    Kelas {activeClass?.name} · Dapat dikelola oleh pembuat grup &amp; Ketua Kelas
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-[#C6DDD4] hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#111C18] mb-1">
                    Nama Grup Chat <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={LIMITS.STUDENT_GROUP_NAME_MAX}
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder="Contoh: Kelompok Belajar Matematika / Piket Jumat"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/25 focus:border-[#064E3B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111C18] mb-1">
                    Kategori Grup
                  </label>
                  <select
                    value={createCategory}
                    onChange={(e) => setCreateCategory(e.target.value as StudentGroupCategory)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                  >
                    {GROUP_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end">
                  <label className="flex items-center gap-2.5 p-2.5 rounded-lg border border-[#D4CFC2] bg-white w-full cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createOpenToClass}
                      onChange={(e) => setCreateOpenToClass(e.target.checked)}
                      className="rounded border-slate-300 text-[#064E3B] focus:ring-[#064E3B]"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-[#111C18] block">Terbuka Sekelas</span>
                      <span className="text-[11px] text-[#5C6660]">Teman sekelas boleh gabung sendiri</span>
                    </div>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#111C18] mb-1">
                  Deskripsi / Tujuan Grup
                </label>
                <textarea
                  rows={2}
                  maxLength={LIMITS.STUDENT_GROUP_DESC_MAX}
                  value={createDescription}
                  onChange={(e) => setCreateDescription(e.target.value)}
                  placeholder="Tuliskan topik diskusi atau aturan singkat grup (opsional)..."
                  className="w-full px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                />
              </div>

              <div className="space-y-2 border-t border-[#EAE6DB] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#111C18]">
                    Undang Teman ke Grup ({createMemberUids.length} dipilih)
                  </label>
                  <div className="relative w-48">
                    <Search className="w-3.5 h-3.5 text-[#7A847E] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={createMemberSearch}
                      onChange={(e) => setCreateMemberSearch(e.target.value)}
                      placeholder="Cari teman..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                    />
                  </div>
                </div>
                {renderMemberPickerList(createMemberUids, toggleCreateMember, createMemberSearch, 'create')}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#EAE6DB]">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creatingGroup || createName.trim().length < 2}
                  className="px-5 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-bold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                >
                  {creatingGroup ? 'Membuat Grup...' : 'Buat Grup Chat'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Group Modal (Ketua Kelas / Group Leader / Wali Kelas / Admin) */}
      {showManageModal && selectedGroup && canManageSelectedGroup && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowManageModal(false)}
        >
          <div
            className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-hidden flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#062C21] text-[#FAF8F2] px-6 py-4 flex items-center justify-between border-b border-[#144D3C]">
              <div className="flex items-center gap-2.5">
                <Crown className="w-5 h-5 text-[#F3D88B]" />
                <div>
                  <h3 className="font-display text-base font-bold">
                    Pengaturan &amp; Moderasi Grup Siswa
                  </h3>
                  <p className="text-[11px] text-[#C6DDD4]">
                    {isOfficialClassLeader
                      ? 'Hak Akses Ketua Kelas'
                      : isAdmin
                      ? 'Hak Akses Administrator'
                      : isAssignedTeacher
                      ? 'Hak Akses Wali Kelas / Guru'
                      : 'Hak Akses Pengurus Grup'}{' '}
                    · {selectedGroup.groupName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowManageModal(false)}
                className="p-1.5 rounded-lg text-[#C6DDD4] hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveManageSettings} className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#111C18] mb-1">
                    Nama Grup Chat <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={LIMITS.STUDENT_GROUP_NAME_MAX}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111C18] mb-1">
                    Kategori Grup
                  </label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value as StudentGroupCategory)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                  >
                    {GROUP_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#111C18] mb-1">
                  Deskripsi / Aturan Grup
                </label>
                <textarea
                  rows={2}
                  maxLength={LIMITS.STUDENT_GROUP_DESC_MAX}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[#D4CFC2] bg-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editOpenToClass}
                    onChange={(e) => setEditOpenToClass(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#064E3B] focus:ring-[#064E3B]"
                  />
                  <div className="text-xs">
                    <span className="font-bold text-[#111C18] block">Terbuka untuk Teman Sekelas</span>
                    <span className="text-[11px] text-[#5C6660]">
                      Jika dimatikan, hanya anggota terpilih yang dapat melihat isi obrolan.
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 bg-amber-50/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editLocked}
                    onChange={(e) => setEditLocked(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400 text-amber-800 focus:ring-amber-600"
                  />
                  <div className="text-xs">
                    <span className="font-bold text-amber-950 block">Mode Tertib (Kunci Obrolan)</span>
                    <span className="text-[11px] text-amber-900">
                      Hanya Ketua Kelas, Pengurus Grup, dan Guru yang dapat mengirim pesan.
                    </span>
                  </div>
                </label>
              </div>

              {/* Member & Co-Leader Roster Manager */}
              <div className="space-y-2 border-t border-[#EAE6DB] pt-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#111C18]">
                      Kelola Anggota ({editMemberUids.length}) &amp; Pengurus ({editLeaderUids.length})
                    </p>
                    <p className="text-[11px] text-[#5C6660]">
                      Centang untuk menambah/mengeluarkan anggota, lalu klik &ldquo;+ Pengurus&rdquo; untuk menunjuk co-admin grup.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-52">
                    <Search className="w-3.5 h-3.5 text-[#7A847E] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={manageMemberSearch}
                      onChange={(e) => setManageMemberSearch(e.target.value)}
                      placeholder="Cari siswa..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                    />
                  </div>
                </div>
                {renderMemberPickerList(editMemberUids, toggleManageMember, manageMemberSearch, 'manage')}
              </div>

              {/* Moderation Danger Zone (Clear Chat / Delete Group) */}
              <div className="border-t border-[#EAE6DB] pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {messages.length > 0 &&
                    (confirmClearMessages ? (
                      <div className="inline-flex items-center gap-1.5 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-lg text-xs">
                        <span className="font-semibold text-amber-900">Bersihkan semua pesan?</span>
                        <button
                          type="button"
                          disabled={clearingMessages}
                          onClick={() => void handleClearMessages()}
                          className="px-2 py-0.5 rounded bg-amber-700 text-white font-semibold hover:bg-amber-800 cursor-pointer disabled:opacity-50"
                        >
                          {clearingMessages ? '...' : 'Ya'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearMessages(false)}
                          className="px-2 py-0.5 rounded bg-white border border-amber-200 text-amber-900 font-semibold cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmClearMessages(true)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Bersihkan Riwayat Chat</span>
                      </button>
                    ))}

                  {confirmDeleteGroup ? (
                    <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 px-2.5 py-1.5 rounded-lg text-xs">
                      <span className="font-semibold text-red-900">Bubarkan grup ini?</span>
                      <button
                        type="button"
                        disabled={deletingGroup}
                        onClick={() => void handleDeleteGroup()}
                        className="px-2.5 py-0.5 rounded bg-red-700 text-white font-semibold hover:bg-red-800 cursor-pointer disabled:opacity-50"
                      >
                        {deletingGroup ? 'Menghapus...' : 'Ya, Bubarkan'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteGroup(false)}
                        className="px-2 py-0.5 rounded bg-white border border-red-200 text-red-800 font-semibold cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteGroup(true)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Bubarkan Grup</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowManageModal(false)}
                    className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={savingSettings || editName.trim().length < 2}
                    className="px-5 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-bold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                  >
                    {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
