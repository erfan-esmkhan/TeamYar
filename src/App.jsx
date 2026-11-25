import React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Users, LayoutDashboard, Plus, Search, FileText, LogOut, Crown,
  ShieldCheck, UploadCloud, Trash2, Download, X, Menu, Sparkles,
  FolderOpen, UserRound, Clock3, CheckCircle2, AlertCircle, Eye, EyeOff, Instagram, Github, Camera, Settings, KeyRound, Save, Pencil, Shield, SearchCheck
} from 'lucide-react';
import { supabase, isConfigured } from './supabase';

const initials = (name='') => name.trim().slice(0, 1) || '؟';
const prettyDate = (value) => new Date(value).toLocaleDateString('fa-IR');
const messageOf = (error) => {
  if (error?.code === 'over_email_send_rate_limit') return 'محدودیت ارسال ایمیل Supabase فعال شده است. لطفاً کمی صبر کنید و دوباره تلاش کنید؛ برای استفاده پایدار، سرویس SMTP اختصاصی تنظیم کنید.';
  if (error?.code === 'over_request_rate_limit' || error?.status === 429) return 'تعداد درخواست‌ها بیش از حد مجاز است. چند دقیقه صبر کنید و دوباره تلاش کنید.';
  if (error?.code === 'user_already_exists') return 'این ایمیل قبلاً ثبت‌نام کرده است. از بخش ورود استفاده کنید.';
  if (error?.message?.includes('ONE_TEAM_PER_ACCOUNT')) return 'این حساب قبلاً یک تیم ثبت کرده است. اگر نقش شما مستر یا سوپرادمین است، لطفاً پس از اجرای اصلاح دیتابیس دوباره تلاش کنید.';
  if (error?.message?.includes('TEAM_PERSON_ALREADY_REGISTERED')) return 'یکی از اعضا یا ثبت‌کننده این تیم قبلاً در تیم دیگری ثبت شده است. هر شخص فقط می‌تواند عضو یک تیم باشد.';
  if (error?.message?.includes('TEAM_NAME_ALREADY_EXISTS')) return 'این نام تیم قبلاً ثبت شده است. لطفاً نام دیگری انتخاب کنید.';
  if (error?.constraint === 'teams_one_team_per_owner_idx') return 'شما قبلاً یک تیم ثبت کرده‌اید؛ هر حساب فقط امکان ثبت یک تیم را دارد.';
  if (error?.message === 'Invalid login credentials') return 'ایمیل یا رمز عبور صحیح نیست.';
  return error?.message || 'مشکلی رخ داد. دوباره تلاش کنید.';
};

function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [teams, setTeams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [authMode, setAuthMode] = useState('login');
  const [auth, setAuth] = useState({ email: '', password: '', name: '' });
  const [showForm, setShowForm] = useState(false);
  const [editingTeam, setEditingTeam] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', members: '', description: '' });
  const [editPdf, setEditPdf] = useState(null);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const authRequestInFlight = useRef(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [form, setForm] = useState({ name: '', members: '', description: '' });
  const [pdf, setPdf] = useState(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [activePage, setActivePage] = useState('dashboard');
  const [managedUsers, setManagedUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [accountForm, setAccountForm] = useState({ fullName: '', password: '', confirmPassword: '' });
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');
  const avatarInputRef = useRef(null);

  const superadmin = profile?.role === 'superadmin';
  const master = profile?.role === 'master' || superadmin;

  useEffect(() => {
    if (profile) setAccountForm(old => ({ ...old, fullName: profile.full_name || '' }));
  }, [profile?.id, profile?.full_name]);
  const myTeam = teams.find(team => team.owner_id === session?.user?.id);

  useEffect(() => {
    if (!isConfigured) { setLoading(false); return; }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (!data.session) setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setAuthMode('recovery');
      setSession(next);
      if (!next) { setProfile(null); setTeams([]); setLoading(false); }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session?.user) loadWorkspace();
  }, [session?.user?.id]);

  async function loadWorkspace() {
    setLoading(true);
    const [{ data: p, error: pe }, { data: t, error: te }] = await Promise.all([
      supabase.from('profiles').select('id, full_name, role, avatar_path').eq('id', session.user.id).single(),
      supabase.from('teams').select('id, name, members, description, pdf_path, phase_status, created_at, owner_id, profiles(full_name, avatar_path), phase_files(id, phase, file_path, file_name, uploaded_at)').order('created_at', { ascending: false })
    ]);
    if (pe) notify(messageOf(pe), 'error');
    if (te) notify(messageOf(te), 'error');
    setProfile(p || null);
    setTeams((t || []).map(team => ({ ...team, phase_files: team.phase_files || [] })));
    setLoading(false);
  }

  async function loadManagedUsers() {
    if (!superadmin) return;
    setUsersLoading(true);
    const { data, error } = await supabase.rpc('superadmin_list_users');
    if (error) notify(messageOf(error), 'error');
    else setManagedUsers(data || []);
    setUsersLoading(false);
  }

  async function changeUserRole(user, role) {
    if (!superadmin) return;
    const action = role === 'master' ? 'مستر' : 'کاربر عادی';
    if (!window.confirm(`نقش «${user.full_name || user.email}» به ${action} تغییر کند؟`)) return;
    setBusy(true);
    const { error } = await supabase.rpc('superadmin_set_user_role', {
      p_user_id: user.id,
      p_new_role: role
    });
    if (error) notify(messageOf(error), 'error');
    else {
      notify(`سطح دسترسی کاربر به ${action} تغییر کرد.`);
      await loadManagedUsers();
    }
    setBusy(false);
  }

  function notify(text, type='success') {
    setNotice({ text, type });
    window.setTimeout(() => setNotice(null), 4200);
  }

  async function handleAuth(e) {
    e.preventDefault();
    if (authRequestInFlight.current) return;
    authRequestInFlight.current = true;
    setBusy(true);
    try {
      if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: auth.email, password: auth.password,
          options: { data: { full_name: auth.name } }
        });
        if (error) throw error;
        if (data.session) {
          notify('ثبت‌نام با موفقیت انجام شد؛ به تیم‌یار خوش آمدی.');
          setSession(data.session);
        } else {
          notify('حساب ساخته شد. برای فعال‌سازی، صندوق ایمیلت را بررسی کن.');
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email: auth.email, password: auth.password });
        if (error) throw error;
        notify('با موفقیت وارد تیم‌یار شدی. خوش آمدی!');
        setSession(data.session);
      }
    } catch (e) { notify(messageOf(e), 'error'); }
    finally {
      authRequestInFlight.current = false;
      setBusy(false);
    }
  }

  function avatarUrl(path) {
    if (!path) return null;
    return supabase.storage.from('profile-avatars').getPublicUrl(path).data.publicUrl;
  }

  async function uploadAvatar(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return notify('لطفاً یک فایل تصویری انتخاب کنید.', 'error');
    if (file.size > 5 * 1024 * 1024) return notify('حجم تصویر باید حداکثر ۵ مگابایت باشد.', 'error');
    setAvatarBusy(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = session.user.id + '/avatar-' + Date.now() + '.' + ext;
      const { error: uploadError } = await supabase.storage.from('profile-avatars').upload(path, file, { upsert: false, contentType: file.type });
      if (uploadError) throw uploadError;
      const { error: updateError } = await supabase.from('profiles').update({ avatar_path: path }).eq('id', session.user.id);
      if (updateError) throw updateError;
      setProfile(old => ({ ...old, avatar_path: path }));
      notify('تصویر پروفایل با موفقیت تغییر کرد.');
    } catch (e) { notify(messageOf(e), 'error'); }
    finally { setAvatarBusy(false); if (avatarInputRef.current) avatarInputRef.current.value = ''; }
  }
  async function sendPasswordReset() {
    const email = auth.email.trim();
    if (!email) return notify('ابتدا ایمیل حساب خود را وارد کنید.', 'error');
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
      if (error) throw error;
      notify('لینک بازیابی رمز عبور به ایمیل شما ارسال شد.');
    } catch (e) { notify(messageOf(e), 'error'); }
    finally { setBusy(false); }
  }

  async function completePasswordRecovery(e) {
    e.preventDefault();
    if (recoveryPassword.length < 6) return notify('رمز عبور باید حداقل ۶ کاراکتر باشد.', 'error');
    if (recoveryPassword !== recoveryConfirm) return notify('تکرار رمز عبور یکسان نیست.', 'error');
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: recoveryPassword });
      if (error) throw error;
      setRecoveryPassword(''); setRecoveryConfirm(''); setAuthMode('login');
      notify('رمز عبور با موفقیت تغییر کرد.');
    } catch (e) { notify(messageOf(e), 'error'); }
    finally { setBusy(false); }
  }
  async function saveAccountSettings(e) {
    e.preventDefault();
    const fullName = accountForm.fullName.trim();
    if (!fullName) return notify('نام خود را وارد کنید.', 'error');
    if (accountForm.password && accountForm.password.length < 6) return notify('رمز عبور باید حداقل ۶ کاراکتر باشد.', 'error');
    if (accountForm.password !== accountForm.confirmPassword) return notify('تکرار رمز عبور با رمز جدید یکسان نیست.', 'error');
    setBusy(true);
    try {
      if (fullName !== (profile?.full_name || '')) {
        const { error } = await supabase.from('profiles').update({ full_name: fullName }).eq('id', session.user.id);
        if (error) throw error;
        setProfile(old => ({ ...old, full_name: fullName }));
      }
      if (accountForm.password) {
        const { error } = await supabase.auth.updateUser({ password: accountForm.password });
        if (error) throw error;
      }
      setAccountForm(old => ({ ...old, password: '', confirmPassword: '' }));
      notify('اطلاعات حساب با موفقیت به‌روزرسانی شد.');
    } catch (e) { notify(messageOf(e), 'error'); }
    finally { setBusy(false); }
  }

  async function signOut() {
    await supabase.auth.signOut();
    setSession(null);
  }

  async function createTeam(e) {
    e.preventDefault();
    if (myTeam && !master) return notify('شما قبلاً یک تیم ثبت کرده‌اید و امکان ثبت تیم دوم را ندارید.', 'error');
    if (!form.name.trim()) return notify('نام تیم را وارد کنید.', 'error');
    if (pdf && (pdf.type !== 'application/pdf' || pdf.size > 15 * 1024 * 1024))
      return notify('فقط PDF با حجم حداکثر ۱۵ مگابایت مجاز است.', 'error');
    setBusy(true);
    const teamId = crypto.randomUUID();
    let path = null;
    let teamCreated = false;
    try {
      const members = form.members.split('\n').map(x => x.trim()).filter(Boolean);
      // Create through a narrowly scoped SECURITY DEFINER RPC to avoid
      // conflicting table INSERT policies while still binding ownership to auth.uid().
      const { error: insertError } = await supabase.rpc('create_team', {
        p_team_id: teamId,
        p_name: form.name.trim(),
        p_members: members,
        p_description: form.description.trim()
      });
      if (insertError) throw insertError;
      teamCreated = true;

      if (pdf) {
        path = `${session.user.id}/${teamId}/phase-1-${Date.now()}-${pdf.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error: uploadError } = await supabase.storage.from('team-pdfs').upload(path, pdf, {
          contentType: 'application/pdf', upsert: false
        });
        if (uploadError) throw uploadError;

        const { error: updateError } = await supabase.from('teams').update({ pdf_path: path }).eq('id', teamId);
        if (updateError) throw updateError;

        const { error: phaseFileError } = await supabase.from('phase_files').insert({
          team_id: teamId, phase: 1, file_path: path, file_name: pdf.name
        });
        if (phaseFileError) throw phaseFileError;
      }

      setShowForm(false); setForm({ name: '', members: '', description: '' }); setPdf(null);
      notify('تیم با موفقیت ثبت شد.');
      await loadWorkspace();
    } catch (e) {
      if (path) await supabase.storage.from('team-pdfs').remove([path]);
      if (teamCreated) await supabase.from('teams').delete().eq('id', teamId);
      notify(messageOf(e), 'error');
    } finally { setBusy(false); }
  }

  function startEditTeam(team) {
    if (!master) return notify('فقط مستر اجازه ویرایش اطلاعات تیم‌ها را دارد.', 'error');
    setEditingTeam(team);
    setEditForm({ name: team.name || '', members: (team.members || []).join('\n'), description: team.description || '' });
    setEditPdf(null);
  }

  async function updateTeam(e) {
    e.preventDefault();
    if (!master || !editingTeam) return;
    if (!editForm.name.trim()) return notify('نام تیم را وارد کنید.', 'error');
    if (editPdf && (editPdf.type !== 'application/pdf' || editPdf.size > 15 * 1024 * 1024))
      return notify('فقط PDF با حجم حداکثر ۱۵ مگابایت مجاز است.', 'error');
    setBusy(true);
    let newPath = null;
    try {
      if (editPdf) {
        const safeName = editPdf.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        newPath = `${session.user.id}/${editingTeam.id}/phase-1-${Date.now()}-${safeName}`;
        const { error: uploadError } = await supabase.storage.from('team-pdfs').upload(newPath, editPdf, {
          contentType: 'application/pdf', upsert: false
        });
        if (uploadError) throw uploadError;
      }
      const members = editForm.members.split('\n').map(x => x.trim()).filter(Boolean);
      const updates = {
        name: editForm.name.trim(),
        members,
        description: editForm.description.trim(),
        ...(newPath ? { pdf_path: newPath } : {})
      };
      const { error } = await supabase.from('teams').update(updates).eq('id', editingTeam.id);
      if (error) {
        if (newPath) await supabase.storage.from('team-pdfs').remove([newPath]);
        throw error;
      }
      if (newPath) {
        const existingPhaseOne = (editingTeam.phase_files || []).find(item => item.phase === 1);
        const phasePayload = { team_id: editingTeam.id, phase: 1, file_path: newPath, file_name: editPdf.name, uploaded_at: new Date().toISOString() };
        const { error: phaseError } = existingPhaseOne
          ? await supabase.from('phase_files').update(phasePayload).eq('id', existingPhaseOne.id)
          : await supabase.from('phase_files').insert(phasePayload);
        if (phaseError) throw phaseError;
      }
      if (newPath && editingTeam.pdf_path) {
        const { error: removeError } = await supabase.storage.from('team-pdfs').remove([editingTeam.pdf_path]);
        if (removeError) console.warn('Old PDF could not be removed:', removeError.message);
      }
      setEditingTeam(null);
      setEditPdf(null);
      notify('اطلاعات تیم با موفقیت ویرایش شد.');
      await loadWorkspace();
    } catch (e) {
      if (newPath) await supabase.storage.from('team-pdfs').remove([newPath]);
      notify(messageOf(e), 'error');
    } finally { setBusy(false); }
  }

  async function toggleTeamPhase(team, phase, isOpen) {
    if (!master) return notify('فقط مسترها می‌توانند وضعیت فازها را تغییر دهند.', 'error');
    setBusy(true);
    try {
      const { error } = await supabase.rpc('set_team_phase_status', {
        p_team_id: team.id,
        p_phase: phase,
        p_open: isOpen
      });
      if (error) throw error;
      setTeams(old => old.map(item => item.id === team.id
        ? { ...item, phase_status: { ...(item.phase_status || { '1': true }), [String(phase)]: isOpen } }
        : item));
      notify(isOpen ? `فاز ${phase} باز شد.` : `فاز ${phase} بسته شد.`);
    } catch (e) {
      notify(messageOf(e), 'error');
    } finally { setBusy(false); }
  }

  async function uploadPhaseOne(team, phase, file, input) {
    if (!file) return;
    if (file.type !== 'application/pdf' || file.size > 15 * 1024 * 1024) {
      notify('فقط فایل PDF با حجم حداکثر ۱۵ مگابایت مجاز است.', 'error');
      if (input) input.value = '';
      return;
    }
    if (!master && !team.phase_status?.[String(phase)]) {
      notify('این فاز بسته است و امکان ارسال یا تغییر فایل وجود ندارد.', 'error');
      if (input) input.value = '';
      return;
    }
    setBusy(true);
    let newPath = null;
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      newPath = `${session.user.id}/${team.id}/phase-${phase}-${Date.now()}-${safeName}`;
      const { error: uploadError } = await supabase.storage.from('team-pdfs').upload(newPath, file, {
        contentType: 'application/pdf', upsert: false
      });
      if (uploadError) throw uploadError;
      const existing = (team.phase_files || []).find(item => item.phase === phase);
      const payload = { team_id: team.id, phase, file_path: newPath, file_name: file.name, uploaded_at: new Date().toISOString() };
      const { error: saveError } = existing
        ? await supabase.from('phase_files').update(payload).eq('id', existing.id)
        : await supabase.from('phase_files').insert(payload);
      if (saveError) throw saveError;
      setTeams(old => old.map(item => item.id === team.id
        ? { ...item, phase_files: [...(item.phase_files || []).filter(x => x.phase !== phase), { ...payload, id: existing?.id || crypto.randomUUID() }] }
        : item));
      notify(`فایل PDF فاز ${phase} با موفقیت بارگذاری شد.`);
    } catch (e) {
      if (newPath) await supabase.storage.from('team-pdfs').remove([newPath]);
      notify(messageOf(e), 'error');
    } finally {
      setBusy(false);
      if (input) input.value = '';
    }
  }

  async function openPdf(team, phase = 1) {
    const submission = (team.phase_files || []).find(item => item.phase === phase);
    const path = submission?.file_path || (phase === 1 ? team.pdf_path : null);
    if (!path) return notify('برای این فاز هنوز فایلی ثبت نشده است.', 'error');
    const { data, error } = await supabase.storage.from('team-pdfs').createSignedUrl(path, 60);
    if (error) return notify(messageOf(error), 'error');
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  async function deleteTeam(team) {
    if (!window.confirm(`تیم «${team.name}» حذف شود؟`)) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('teams').delete().eq('id', team.id);
      if (error) throw error;
      if (team.pdf_path) await supabase.storage.from('team-pdfs').remove([team.pdf_path]);
      setTeams(old => old.filter(t => t.id !== team.id));
      notify('تیم حذف شد.');
    } catch (e) { notify(messageOf(e), 'error'); }
    finally { setBusy(false); }
  }

  const filtered = useMemo(() => teams.filter(t =>
    `${t.name} ${(t.members || []).join(' ')} ${t.profiles?.full_name || ''}`.toLowerCase().includes(query.toLowerCase())
  ), [teams, query]);

  if (!isConfigured) return <SetupScreen />;
  if (loading) return <div className="loading-screen"><div className="loading-brand"><div className="loading-logo"><Users size={34}/></div><div className="loading-title">تیم‌یار</div><div className="loading-subtitle">فضای هوشمند مدیریت تیم‌ها</div><div className="loader"/><span>در حال آماده‌سازی تیم‌یار...</span></div></div>;
  if (authMode === 'recovery' && session) return <RecoveryPasswordScreen password={recoveryPassword} setPassword={setRecoveryPassword} confirm={recoveryConfirm} setConfirm={setRecoveryConfirm} onSubmit={completePasswordRecovery} busy={busy} notice={notice}/>;
  if (!session) return <AuthScreen auth={auth} setAuth={setAuth} authMode={authMode} setAuthMode={setAuthMode} handleAuth={handleAuth} onForgotPassword={sendPasswordReset} busy={busy} notice={notice} />;

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
        <div className="brand"><div className="brand-mark"><Users size={23}/></div><div><b>تیم‌یار</b><small>مدیریت هوشمند تیم‌ها</small></div></div>
        <div className="side-label">فضای کاری</div>
        <button className={`nav-item ${activePage === 'dashboard' ? 'active' : ''}`} onClick={() => { setActivePage('dashboard'); setMobileNav(false); }}><LayoutDashboard size={18}/> داشبورد</button>
        <button className={`nav-item ${activePage === 'settings' ? 'active' : ''}`} onClick={() => { setActivePage('settings'); setMobileNav(false); }}><Settings size={18}/> تنظیمات حساب</button>
        <button className="nav-item" disabled={!!myTeam && !master} onClick={() => setShowForm(true)}><Plus size={18}/> {myTeam && !master ? "شما یک تیم ثبت کرده‌اید" : "ثبت تیم جدید"}</button>
        {superadmin && <button className={`nav-item ${activePage === 'user-management' ? 'active' : ''}`} onClick={() => { setActivePage('user-management'); setMobileNav(false); loadManagedUsers(); }}><Shield size={18}/> مدیریت کاربران</button>}
        <div className="side-spacer"/>
        <div className="sidebar-help"><Sparkles size={18}/><b>همکاری بهتر، ساده‌تر</b><p>همه فایل‌ها و اعضای تیم‌ها در یک فضای منظم.</p></div>
        <div className="side-foot">ساخته‌شده با ♥ برای همکاری بهتر</div>
        <button className="nav-item logout" onClick={signOut}><LogOut size={18}/> خروج از حساب</button>
      </aside>
      {mobileNav && <div className="nav-scrim" onClick={() => setMobileNav(false)}/>}
      <main className="main-area">
        <header className="topbar">
          <button className="icon-btn mobile-menu" onClick={() => setMobileNav(!mobileNav)}><Menu/></button>
          <div><div className="breadcrumb">فضای کاری <span>/</span> {activePage === 'settings' ? 'تنظیمات حساب' : activePage === 'user-management' ? 'مدیریت کاربران' : 'داشبورد'}</div><div className="top-title">{activePage === 'settings' ? 'تنظیمات حساب' : activePage === 'user-management' ? 'مدیریت کاربران' : 'داشبورد'}</div></div>
          <div className="top-user">
            <div className="avatar">{profile?.avatar_path ? <img src={avatarUrl(profile.avatar_path)} alt="تصویر پروفایل"/> : initials(profile?.full_name)}</div>
            <div className="user-meta"><b>{profile?.full_name || session.user.email}</b><span>{superadmin ? 'سوپرادمین' : master ? 'مستر' : 'کاربر عادی'}</span></div>
            {superadmin ? <span className="role-pill superadmin-pill"><Shield size={13}/> سوپرادمین</span> : master && <span className="role-pill"><Crown size={13}/> مستر</span>}
          </div>
        </header>

        {activePage === 'user-management' && superadmin ? <section className="user-management-page">
          <div className="section-heading"><div><h2>مدیریت سطح دسترسی</h2><p>فهرست کاربران و مسترها؛ فقط سوپرادمین امکان تغییر نقش دارد.</p></div><span className="count-pill">{managedUsers.length} حساب</span></div>
          <div className="toolbar"><div className="search-box"><SearchCheck size={18}/><input value={userSearch} onChange={e=>setUserSearch(e.target.value)} placeholder="جستجو بر اساس نام یا ایمیل..."/></div><button className="outline-btn" onClick={loadManagedUsers} disabled={usersLoading}><Users size={16}/> بروزرسانی</button></div>
          {usersLoading ? <div className="empty-state">در حال دریافت کاربران...</div> : <div className="managed-users-list">
            {managedUsers.filter(u=>`${u.full_name || ''} ${u.email || ''}`.toLowerCase().includes(userSearch.toLowerCase())).map(user=><article className="managed-user-card" key={user.id}>
              <div className="managed-user-avatar">{initials(user.full_name || user.email || '')}</div>
              <div className="managed-user-info"><b>{user.full_name || 'بدون نام'}</b><span>{user.email}</span></div>
              <span className={`managed-role role-${user.role}`}>{user.role === 'superadmin' ? 'سوپرادمین' : user.role === 'master' ? 'مستر' : 'کاربر عادی'}</span>
              {user.role === 'user' ? <button className="role-action promote" disabled={busy} onClick={()=>changeUserRole(user,'master')}><Crown size={15}/> ارتقا به مستر</button> : user.role === 'master' ? <button className="role-action demote" disabled={busy} onClick={()=>changeUserRole(user,'user')}><Shield size={15}/> تبدیل به کاربر</button> : <span className="superadmin-self-label">دسترسی ارشد</span>}
            </article>)}
            {managedUsers.length===0 && <div className="empty-state">کاربری برای نمایش وجود ندارد.</div>}
          </div>}
        </section> : null}
        {activePage === 'settings' ? <AccountSettings profile={{...profile, email: session.user.email}} form={accountForm} setForm={setAccountForm} onSubmit={saveAccountSettings} busy={busy} avatarUrl={avatarUrl} uploadAvatar={uploadAvatar} avatarBusy={avatarBusy} avatarInputRef={avatarInputRef}/> : activePage === 'user-management' ? null : <>
        <section className="welcome-card">
          <div className="welcome-content">
            <span className="eyebrow"><Sparkles size={14}/> فضای اختصاصی شما</span>
            <h1>سلام {profile?.full_name?.split(' ')[0] || 'دوست عزیز'}، خوش آمدی! <span>✦</span></h1>
            <p>تیم‌ها، اعضا و فایل‌های پروژه‌ات را یکجا مدیریت کن.</p>
            <button className="primary-btn" disabled={!!myTeam && !master} onClick={() => setShowForm(true)}><Plus size={18}/> {myTeam && !master ? "تیم شما ثبت شده است" : "ثبت تیم جدید"}</button>
          </div>
          <div className="welcome-art"><div className="orb orb-one"/><div className="orb orb-two"/><div className="art-icon"><Users size={54}/></div><div className="float-card"><CheckCircle2 size={16}/> فضای تیمی آماده است</div></div>
        </section>

        <section className="stats-grid">
          <Stat icon={<Users/>} label="تعداد تیم‌ها" value={teams.length} color="purple"/>
          <Stat icon={<UserRound/>} label="مجموع اعضای تیم‌ها" value={teams.reduce((n,t)=>n+(t.members?.length||0),0)} color="blue"/>
          <Stat icon={<FileText/>} label="فایل‌های PDF" value={teams.filter(t=>t.pdf_path).length} color="green"/>
          <Stat icon={master ? <Crown/> : <ShieldCheck/>} label="سطح دسترسی" value={superadmin ? 'سوپرادمین' : master ? 'مستر' : 'عادی'} color="orange" text/>
        </section>

        <section className="content-section">
          <div className="section-heading"><div><h2>تیم‌های ثبت‌شده</h2><p>{master ? "حساب مدیر کل امکان ثبت نامحدود تیم را دارد." : myTeam ? "شما قبلاً تیم خود را ثبت کرده‌اید؛ هر حساب عادی فقط یک تیم می‌تواند ثبت کند." : "هر حساب عادی امکان ثبت فقط یک تیم را دارد."} نمایش اطلاعات، اعضا و فایل PDF تیم‌ها برای کاربران واردشده.</p></div><span className="count-pill">{filtered.length} تیم</span></div>
          <div className="toolbar"><div className="search-box"><Search size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="جستجو بر اساس نام تیم یا اعضا..."/></div><button className="outline-btn" disabled={!!myTeam && !master} onClick={() => setShowForm(true)}><Plus size={17}/> {myTeam && !master ? "ثبت تیم انجام شده" : "تیم جدید"}</button></div>
          {filtered.length === 0 ? <div className="empty-state"><div className="empty-icon"><FolderOpen size={34}/></div><h3>{query ? 'نتیجه‌ای پیدا نشد' : 'هنوز تیمی ثبت نشده!'}</h3><p>{query ? 'عبارت دیگری را امتحان کن.' : 'اولین تیم خودت را بساز و فایل PDF آن را بارگذاری کن.'}</p>{!query && (!myTeam || master) && <button className="primary-btn" onClick={()=>setShowForm(true)}><Plus size={17}/> ثبت اولین تیم</button>}</div> :
            <div className="team-grid">{filtered.map(team => <TeamCard key={team.id} team={team} canDelete={master || team.owner_id === session.user.id} canEdit={master} canUploadPhaseOne={master || team.owner_id === session.user.id} onPdf={openPdf} onPhaseOneUpload={uploadPhaseOne} onTogglePhase={toggleTeamPhase} onEdit={startEditTeam} onDelete={deleteTeam}/>) }</div>}
        </section>
        <footer className="footer">
          <div>© {new Date().getFullYear()} تیم‌یار — همراه تیم‌های موفق</div>
          <div className="footer-credit">Designed & Developed by <strong className="creator-name">Erfan Esmkhani</strong></div>
          <div className="footer-socials">
            <a href="https://instagram.com/erfan.esmkhani" target="_blank" rel="noreferrer" aria-label="Instagram" title="@erfan.esmkhani"><Instagram size={20}/></a>
            <a href="https://github.com/erfan-esmkhan" target="_blank" rel="noreferrer" aria-label="GitHub" title="erfan-esmkhan"><Github size={20}/></a>
          </div>
        </footer>
        </>}
      </main>

      {showForm && <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget && setShowForm(false)}><div className="modal">
        <div className="modal-head"><div><span className="eyebrow">ثبت اطلاعات</span><h2>ساخت تیم جدید</h2></div><button className="icon-btn" onClick={()=>setShowForm(false)}><X/></button></div>
        <form onSubmit={createTeam} className="team-form">
          <label>نام تیم <span>*</span><input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="مثلاً تیم توسعه وب" required maxLength={80}/></label>
          <label>اعضای تیم <small>هر عضو را در یک خط بنویسید</small><textarea value={form.members} onChange={e=>setForm({...form,members:e.target.value})} placeholder={'عرفان اسم‌خانی\nعلی رضایی\nسارا محمدی'} rows={4}/></label>
          <label>توضیحات <small>اختیاری</small><textarea value={form.description} onChange={e=>setForm({...form,description:e.target.value})} placeholder="توضیح کوتاهی درباره پروژه یا فعالیت تیم..." rows={3}/></label>
          <label className="upload-label">فایل PDF فاز اول پروژه <small>اختیاری؛ می‌توانید بعداً از بخش فاز اول ارسال کنید</small><input type="file" accept="application/pdf,.pdf" onChange={e=>setPdf(e.target.files?.[0] || null)}/><div className="upload-box"><UploadCloud size={26}/><b>{pdf ? pdf.name : 'برای انتخاب فایل کلیک کنید'}</b><small>PDF · حداکثر ۱۵ مگابایت</small></div></label>
          <div className="form-actions"><button type="button" className="outline-btn" onClick={()=>setShowForm(false)}>انصراف</button><button disabled={busy} className="primary-btn">{busy ? 'در حال ثبت...' : <><Plus size={17}/> ثبت تیم</>}</button></div>
        </form>
      </div></div>}
      {editingTeam && <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget && !busy && setEditingTeam(null)}><div className="modal">
        <div className="modal-head"><div><span className="eyebrow">مدیریت تیم</span><h2>ویرایش اطلاعات گروه</h2></div><button className="icon-btn" disabled={busy} onClick={()=>setEditingTeam(null)}><X/></button></div>
        <form onSubmit={updateTeam} className="team-form">
          <label>نام تیم <span>*</span><input value={editForm.name} onChange={e=>setEditForm({...editForm,name:e.target.value})} required maxLength={80}/></label>
          <label>اعضای تیم <small>هر عضو را در یک خط بنویسید</small><textarea value={editForm.members} onChange={e=>setEditForm({...editForm,members:e.target.value})} rows={5}/></label>
          <label>توضیحات <small>اختیاری</small><textarea value={editForm.description} onChange={e=>setEditForm({...editForm,description:e.target.value})} rows={3}/></label>
          <label className="upload-label">جایگزینی فایل PDF <small>در صورت عدم انتخاب، فایل فعلی حفظ می‌شود</small><input type="file" accept="application/pdf,.pdf" onChange={e=>setEditPdf(e.target.files?.[0] || null)}/><div className="upload-box"><UploadCloud size={26}/><b>{editPdf ? editPdf.name : 'برای انتخاب PDF جدید کلیک کنید'}</b><small>PDF · حداکثر ۱۵ مگابایت</small></div></label>
          <div className="form-actions"><button type="button" className="outline-btn" disabled={busy} onClick={()=>setEditingTeam(null)}>انصراف</button><button disabled={busy} className="primary-btn">{busy ? 'در حال ذخیره...' : <><Save size={17}/> ذخیره تغییرات</>}</button></div>
        </form>
      </div></div>}
      {notice && <div className={`toast ${notice.type}`} role="status" aria-live="polite"><span>{notice.type==='error' ? <AlertCircle/> : <CheckCircle2/>}</span>{notice.text}</div>}
    </div>
  );
}


function AccountSettings({ profile, form, setForm, onSubmit, busy, avatarUrl, uploadAvatar, avatarBusy, avatarInputRef }) {
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  return <section className="account-settings-page">
    <div className="settings-intro">
      <div className="settings-icon"><Settings size={25}/></div>
      <div><span className="eyebrow">PERSONAL SETTINGS</span><h1>تنظیمات حساب کاربری</h1><p>نام نمایشی و رمز عبور حساب خود را از این بخش مدیریت کنید.</p></div>
    </div>
    <div className="settings-card">
      <div className="settings-section-title"><Camera size={18}/><div><b>تصویر پروفایل</b><small>تصویر شخصی شما برای سایر کاربران نمایش داده می‌شود</small></div></div>
      <div className="settings-avatar-row"><div className="settings-avatar">{profile?.avatar_path ? <img src={avatarUrl(profile.avatar_path)} alt="تصویر پروفایل"/> : <span>{initials(profile?.full_name)}</span>}</div><div><button className="outline-btn" type="button" disabled={avatarBusy} onClick={() => avatarInputRef.current?.click()}><Camera size={16}/>{avatarBusy ? "در حال بارگذاری..." : "انتخاب تصویر جدید"}</button><small>JPG، PNG، WEBP یا GIF — حداکثر ۵ مگابایت</small><input ref={avatarInputRef} className="avatar-file-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => uploadAvatar(e.target.files?.[0])}/></div></div>
      <form className="settings-inner-form" onSubmit={onSubmit}>
      <div className="settings-section-title"><UserRound size={18}/><div><b>اطلاعات شخصی</b><small>نامی که در تیم‌یار نمایش داده می‌شود</small></div></div>
      <label className="settings-field">نام و نام خانوادگی
        <input value={form.fullName} onChange={e => setForm(old => ({ ...old, fullName: e.target.value }))} placeholder="نام خود را وارد کنید" maxLength={80} required/>
      </label>
      <div className="settings-readonly"><span>ایمیل حساب</span><b>{profile?.email || 'ایمیل ثبت‌شده'}</b><small>با این قسمت شوخی نکن !</small></div>
      <div className="settings-divider"/>
      <div className="settings-section-title"><KeyRound size={18}/><div><b>تغییر رمز عبور</b><small>اگر قصد تغییر رمز ندارید، فیلدها را خالی بگذارید</small></div></div>
      <label className="settings-field">رمز عبور جدید
        <div className="password-field"><input type={showPassword ? "text" : "password"} autoComplete="new-password" value={form.password} onChange={e => setForm(old => ({ ...old, password: e.target.value }))} placeholder="حداقل ۶ کاراکتر" minLength={6}/><button type="button" className="password-toggle" onClick={() => setShowPassword(v => !v)} aria-label="نمایش یا مخفی کردن رمز">{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div>
      </label>
      <label className="settings-field">تکرار رمز عبور جدید
        <div className="password-field"><input type={showConfirm ? "text" : "password"} autoComplete="new-password" value={form.confirmPassword} onChange={e => setForm(old => ({ ...old, confirmPassword: e.target.value }))} placeholder="رمز عبور جدید را دوباره وارد کنید"/><button type="button" className="password-toggle" onClick={() => setShowConfirm(v => !v)} aria-label="نمایش یا مخفی کردن رمز">{showConfirm ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div>
      </label>
      <div className="settings-actions"><button className="primary-btn" disabled={busy}><Save size={17}/>{busy ? 'در حال ذخیره...' : 'ذخیره تغییرات'}</button></div>
      </form>
    </div>
  </section>;
}

function Stat({icon,label,value,color,text}) {
  return <div className="stat-card"><div className={`stat-icon ${color}`}>{icon}</div><div><span>{label}</span><strong className={text?'stat-text':''}>{value}</strong></div></div>;
}

function TeamCard({team, canDelete, canEdit, canUploadPhaseOne, onPdf, onPhaseOneUpload, onTogglePhase, onEdit, onDelete}) {
  const members = team.members || [];
  const phaseInputs = useRef({});
  const phaseStatus = team.phase_status || { '1': true, '2': false, '3': false, '4': false, '5': false };
  const openCount = [1,2,3,4,5].filter(n => phaseStatus[String(n)] === true).length;
  const phaseNames = ['فاز اول پروژه','فاز دوم پروژه','فاز سوم پروژه','فاز چهارم پروژه','فاز پنجم پروژه'];
  return <article className="team-card">
    <div className="team-card-top"><div className="team-symbol"><Users size={22}/></div><span className="status"><i/> ثبت‌شده</span></div>
    <h3>{team.name}</h3><p className="team-desc">{team.description || 'برای این تیم توضیحی ثبت نشده است.'}</p>
    <div className="team-meta"><span><UserRound size={15}/> {members.length} عضو</span><span><Clock3 size={15}/> {prettyDate(team.created_at)}</span></div>
    <div className="members-row">{members.length ? <div className="member-name-list">{members.map((m,i)=><span className="member-name-chip" key={`${m}-${i}`}><UserRound size={13}/>{m}</span>)}</div> : <small>عضوی ثبت نشده</small>}</div>
    <div className="project-phases">
      <div className="phase-progress-head"><b>پیشرفت پروژه</b><span>{openCount} از ۵ فاز · {openCount * 20}٪</span></div>
      <div className="phase-progress-track"><div className="phase-progress-fill" style={{ width: `${openCount * 20}%` }}/></div>
      <div className="phase-list">
        {[1,2,3,4,5].map(n => {
          const isOpen = phaseStatus[String(n)] === true;
          return <div className={`phase-item ${isOpen ? 'phase-open' : 'phase-locked'}`} key={n}>
            <div className="phase-number">{isOpen ? n : <span className="phase-lock-symbol">🔒</span>}</div>
            <div className="phase-info"><b>{phaseNames[n-1]}</b><small>{team.phase_files?.some(item => item.phase === n) || (n === 1 && team.pdf_path) ? 'فایل PDF ارسال شده است' : (isOpen ? 'آماده دریافت فایل PDF' : 'این فاز بسته است')}</small></div>
            {(team.phase_files?.some(item => item.phase === n) || (n === 1 && team.pdf_path)) && <button className="icon-btn pdf-btn" title={`مشاهده PDF فاز ${n}`} onClick={()=>onPdf(team, n)}><Eye size={16}/></button>}
            {(isOpen || canEdit) && canUploadPhaseOne && <><input ref={el => phaseInputs.current[n] = el} className="phase-file-input" type="file" accept="application/pdf,.pdf" onChange={e=>onPhaseOneUpload(team,n,e.target.files?.[0],e.target)}/><button className="phase-upload-btn" type="button" onClick={()=>phaseInputs.current[n]?.click()}><UploadCloud size={15}/>{team.phase_files?.some(item => item.phase === n) ? 'تعویض PDF' : 'ارسال PDF'}</button></>}
            {canEdit ? <button className={`phase-toggle-btn ${isOpen ? 'is-open' : 'is-closed'}`} type="button" disabled={false} onClick={()=>onTogglePhase(team,n,!isOpen)}>{isOpen ? '🔓 بستن' : '🔓 باز کردن'}</button> : <span className="phase-lock-label">{isOpen ? 'باز' : 'بسته'}</span>}
          </div>;
        })}
      </div>
    </div>
    <div className="card-divider"/>
    <div className="card-bottom"><div className="pdf-chip"><FileText size={16}/> PDF فاز اول</div><div className="card-actions">{canEdit && <button className="icon-btn" title="ویرایش اطلاعات تیم" onClick={()=>onEdit(team)}><Pencil size={17}/></button>}{canDelete && <button className="icon-btn danger-btn" title="حذف تیم" onClick={()=>onDelete(team)}><Trash2 size={17}/></button>}</div></div>
    <div className="owner-line">{team.profiles?.avatar_path && <img className="owner-avatar" src={supabase.storage.from('profile-avatars').getPublicUrl(team.profiles.avatar_path).data.publicUrl} alt=""/>} ثبت‌کننده: {team.profiles?.full_name || 'کاربر'}</div>
  </article>;
}

function RecoveryPasswordScreen({password,setPassword,confirm,setConfirm,onSubmit,busy,notice}) {
  const [showPassword,setShowPassword] = useState(false);
  const [showConfirm,setShowConfirm] = useState(false);
  return <div className="auth-page"><div className="auth-card">
    <div className="auth-icon"><KeyRound size={27}/></div><span className="eyebrow">PASSWORD RECOVERY</span>
    <h1>تنظیم رمز عبور جدید</h1><p>رمز عبور جدید خود را وارد و برای تأیید دوباره تکرار کنید.</p>
    <form className="auth-form" onSubmit={onSubmit}>
      <label>رمز عبور جدید<div className="password-field"><input type={showPassword?'text':'password'} autoComplete="new-password" minLength={6} required value={password} onChange={e=>setPassword(e.target.value)} placeholder="حداقل ۶ کاراکتر" dir="ltr"/><button type="button" className="password-toggle" onClick={()=>setShowPassword(v=>!v)}>{showPassword?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></label>
      <label>تکرار رمز عبور<div className="password-field"><input type={showConfirm?'text':'password'} autoComplete="new-password" minLength={6} required value={confirm} onChange={e=>setConfirm(e.target.value)} placeholder="رمز را دوباره وارد کنید" dir="ltr"/><button type="button" className="password-toggle" onClick={()=>setShowConfirm(v=>!v)}>{showConfirm?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></label>
      <button className="primary-btn auth-submit" disabled={busy}>{busy?'در حال ذخیره...':'ثبت رمز عبور جدید'}</button>
    </form>
    {notice && <div className={'toast '+notice.type} role="status">{notice.text}</div>}
  </div></div>;
}
function AuthScreen({auth,setAuth,authMode,setAuthMode,handleAuth,onForgotPassword,busy,notice}) {
  const [showPassword,setShowPassword] = useState(false);
  return <div className="auth-page"><div className="auth-decoration deco-a"/><div className="auth-decoration deco-b"/>
    <div className="auth-brand"><div className="brand-mark"><Users/></div><b>تیم‌یار</b><span>مدیریت هوشمند تیم‌ها</span></div>
    <div className="auth-card"><div className="auth-icon"><ShieldCheck size={27}/></div><span className="eyebrow">به تیم‌یار خوش آمدید</span><h1>{authMode==='login'?'ورود به حساب کاربری':'ساخت حساب کاربری'}</h1><p>{authMode==='login'?'برای ادامه وارد فضای کاری خود شوید.':'حساب خود را بسازید و اولین تیم را ثبت کنید.'}</p>
      <form onSubmit={handleAuth} className="auth-form">
        {authMode==='signup' && <label>نام و نام خانوادگی<input disabled={busy} required value={auth.name} onChange={e=>setAuth({...auth,name:e.target.value})} placeholder="نام شما"/></label>}
        <label>ایمیل<input disabled={busy} type="email" required value={auth.email} onChange={e=>setAuth({...auth,email:e.target.value})} placeholder="name@example.com" dir="ltr"/></label>
        <label>رمز عبور<div className="password-field"><input disabled={busy} type={showPassword ? "text" : "password"} minLength={6} required value={auth.password} onChange={e=>setAuth({...auth,password:e.target.value})} placeholder="حداقل ۶ کاراکتر" dir="ltr"/><button type="button" className="password-toggle" onClick={()=>setShowPassword(v=>!v)} aria-label="نمایش یا مخفی کردن رمز">{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div></label>
        {authMode === 'login' && <button type="button" className="forgot-password-link" disabled={busy} onClick={onForgotPassword}>رمز عبور را فراموش کرده‌اید؟</button>}
        <button className="primary-btn auth-submit" disabled={busy}>{busy?'لطفاً صبر کنید':authMode==='login'?'ورود به تیم‌یار':'ثبت‌نام و ایجاد حساب'}</button>
      </form>
      <div className="auth-switch">{authMode==='login'?'حساب کاربری ندارید؟':'قبلاً ثبت‌نام کرده‌اید؟'} <button disabled={busy} onClick={()=>setAuthMode(authMode==='login'?'signup':'login')}>{authMode==='login'?'ثبت‌نام کنید':'وارد شوید'}</button></div>
    </div><div className="auth-foot"><span>Designed & Developed by</span> <b className="creator-name">Erfan Esmkhani</b>
      <div className="auth-socials"><a href="https://instagram.com/erfan.esmkhani" target="_blank" rel="noreferrer" aria-label="Instagram" title="@erfan.esmkhani"><Instagram size={20}/></a><a href="https://github.com/erfan-esmkhan" target="_blank" rel="noreferrer" aria-label="GitHub" title="erfan-esmkhan"><Github size={20}/></a></div>
    </div>
    {notice && <div className={`toast ${notice.type}`} role="status" aria-live="polite"><span>{notice.type==='error' ? <AlertCircle/> : <CheckCircle2/>}</span>{notice.text}</div>}
  </div>;
}

function SetupScreen() {
  return <div className="setup-page"><div className="setup-card"><div className="brand-mark"><Users/></div><h1>راه‌اندازی تیم‌یار</h1><p>برای اتصال سایت به پایگاه داده، اطلاعات پروژه Supabase را وارد کنید.</p><ol><li>در Supabase یک پروژه بسازید.</li><li>فایل <code>.env.example</code> را به <code>.env</code> تغییر نام دهید.</li><li>آدرس Project URL و کلید anon/public را در آن قرار دهید.</li><li>دستور <code>npm run dev</code> را اجرا و صفحه را تازه‌سازی کنید.</li></ol><div className="setup-note"><ShieldCheck size={18}/> کلید service_role را هرگز در این فایل یا کد مرورگر قرار ندهید.</div></div></div>;
}

export default App;