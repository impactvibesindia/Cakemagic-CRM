import { useState } from 'react';
import { Avatar, Button, EmptyState, ErrorNote, Field, Loading, Modal, PageHeader, Pill, Segmented, Toggle } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useApp } from '../lib/appContext.js';
import { JOBS } from '../lib/constants.js';
import { timeAgo } from '../lib/format.js';
import { useData } from '../lib/hooks.js';

function MemberForm({ member, onClose, onSaved }) {
  const { toast, user } = useApp();
  const editing = Boolean(member._id);
  const isSelf = editing && member._id === user._id;
  const [form, setForm] = useState({
    name: member.name || '',
    email: member.email || '',
    role: member.role || 'staff',
    active: member.active ?? true,
    jobs: member.jobs || [],
    phone: member.phone || '',
    available: member.available ?? true,
    password: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e?.target ? e.target.value : e }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = { name: form.name, email: form.email, role: form.role, active: form.active, jobs: form.jobs, phone: form.phone, ...(editing ? { available: form.available } : {}) };
    if (form.password) body.password = form.password;
    try {
      if (editing) await api.patch(`/users/${member._id}`, body);
      else await api.post('/users', { ...body, password: form.password });
      toast(editing ? `${form.name} updated` : `${form.name} can now log in`);
      onSaved();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? `Edit ${member.name}` : 'Add a team member'}
      subtitle={editing ? undefined : 'They sign in with this email and password. There is no public sign-up.'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="member-form" icon="check" busy={busy}>
            {editing ? 'Save' : 'Add member'}
          </Button>
        </>
      }
    >
      <form id="member-form" className="form" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Name" required>
            <input value={form.name} onChange={set('name')} required maxLength={80} autoFocus />
          </Field>
          <Field label="Email" required>
            <input type="email" value={form.email} onChange={set('email')} required maxLength={160} />
          </Field>
          <Field label={editing ? 'New password' : 'Password'} required={!editing} hint={editing ? 'Leave empty to keep their password. Changing it logs them out.' : 'At least 8 characters'}>
            <input type="text" value={form.password} onChange={set('password')} minLength={8} required={!editing} autoComplete="new-password" />
          </Field>
          <Field label="Phone" hint="Shown to the customer when this person looks after them">
            <input value={form.phone} onChange={set('phone')} maxLength={30} inputMode="tel" />
          </Field>
          <Field label="Access">
            <Segmented
              value={form.role}
              onChange={(v) => !isSelf && setForm((f) => ({ ...f, role: v }))}
              options={[
                { value: 'staff', label: 'Team', icon: 'user' },
                { value: 'admin', label: 'Admin', icon: 'key' },
              ]}
            />
          </Field>
        </div>
        <div className="field">
          <span className="field-label">Jobs</span>
          <div className="chip-row" role="group" aria-label="Jobs">
            {Object.entries(JOBS).map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={`chip ${form.jobs.includes(key) ? 'active' : ''}`}
                aria-pressed={form.jobs.includes(key)}
                onClick={() => setForm((f) => ({ ...f, jobs: f.jobs.includes(key) ? f.jobs.filter((j) => j !== key) : [...f.jobs, key] }))}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="field-hint">WhatsApp leads go to Sales, cakes to Chef, deliveries to Delivery. With no job picked they can do every step.</span>
        </div>
        <p className="muted small">
          Team members handle leads, orders and customers. Admins can also change the menu, the team, settings and delete records.
        </p>
        {editing && !isSelf && (
          <Toggle checked={form.active} onChange={(v) => setForm((f) => ({ ...f, active: v }))} label="Can log in" icon="lock" />
        )}
        {editing && <Toggle checked={form.available} onChange={(v) => setForm((f) => ({ ...f, available: v }))} label="Gets new leads" icon="sparkles" />}
        <ErrorNote error={error} />
      </form>
    </Modal>
  );
}

export default function Team() {
  const { isAdmin, version, refresh, reloadTeam, user } = useApp();
  const [editing, setEditing] = useState(null);
  const { data, error, loading } = useData((signal) => (isAdmin ? api.get('/users', { signal }) : Promise.resolve({ users: [] })), [version, isAdmin]);

  if (!isAdmin) {
    return (
      <div className="page">
        <EmptyState icon="lock" title="Admins only" text="Ask an admin to add or change team members." />
      </div>
    );
  }

  return (
    <div className="page team-page">
      <PageHeader title="Team" subtitle="People who can sign in to this workspace.">
        <Button icon="plus" onClick={() => setEditing({})}>
          Add member
        </Button>
      </PageHeader>
      <ErrorNote error={error} />
      {!data && loading ? (
        <Loading />
      ) : (
        <div className="team-grid">
          {(data?.users || []).map((m) => (
            <button type="button" key={m._id} className={`team-card ${m.active ? '' : 'inactive'}`} onClick={() => setEditing(m)}>
              <Avatar name={m.name} size={48} />
              <strong>
                {m.name}
                {m._id === user._id ? ' (you)' : ''}
              </strong>
              <span className="muted small">{m.email}</span>
              <span className="team-pills">
                <Pill color={m.role === 'admin' ? '#8a1c3f' : '#1d4ed8'}>{m.role === 'admin' ? 'Admin' : 'Team'}</Pill>
                {!m.active && <Pill color="#78716c">Switched off</Pill>}
                {m.active && m.available === false && <Pill color="#b45309">Away</Pill>}
              </span>
              {m.jobs?.length > 0 && <span className="muted small">{m.jobs.map((job) => JOBS[job] || job).join(', ')}</span>}
              <span className="muted small">{m.lastLoginAt ? `Last in ${timeAgo(m.lastLoginAt)}` : 'Never logged in'}</span>
            </button>
          ))}
        </div>
      )}
      {editing && (
        <MemberForm
          member={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
            reloadTeam();
          }}
        />
      )}
    </div>
  );
}
