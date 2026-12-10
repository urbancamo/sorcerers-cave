import { useState, type FormEvent } from 'react';
import { useAction } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { errorText } from './errorText';

const MIN_PASSWORD = 10; // matches the server (convex/passwords.ts), which is what actually enforces it

/** Change your own password: asks for the current one. Other browsers signed in as you are signed out; this one stays. */
export function ChangePassword() {
  const change = useAction(api.invites.changePassword);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const close = () => { setOpen(false); setCurrent(''); setNext(''); setConfirm(''); setError(null); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next !== confirm) { setError('The two new passwords do not match.'); return; }
    setBusy(true);
    setError(null);
    try {
      await change({ currentPassword: current, newPassword: next });
      close();
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  };

  if (!open) {
    return (
      <>
        {done && <span className="scv-admin-note" role="status">Password changed.</span>}
        <button className="scv-ghost" type="button" onClick={() => { setDone(false); setOpen(true); }}>Change password</button>
      </>
    );
  }
  return (
    <form className="scv-panel scv-bug-form scv-admin-card" onSubmit={(e) => void submit(e)} aria-label="Change your password">
      <h2 className="scv-admin-h2">Change your password</h2>
      <div className="scv-bug-field">
        <div className="scv-bug-head"><label htmlFor="scv-chpw-current">Current password</label></div>
        <input id="scv-chpw-current" type="password" value={current} autoComplete="current-password" onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div className="scv-bug-field">
        <div className="scv-bug-head"><label htmlFor="scv-chpw-new">New password</label></div>
        <input id="scv-chpw-new" type="password" value={next} autoComplete="new-password" onChange={(e) => setNext(e.target.value)} />
      </div>
      <div className="scv-bug-field">
        <div className="scv-bug-head"><label htmlFor="scv-chpw-confirm">Confirm new password</label></div>
        <input id="scv-chpw-confirm" type="password" value={confirm} autoComplete="new-password" onChange={(e) => setConfirm(e.target.value)} />
      </div>
      <p className="scv-admin-note">Use at least {MIN_PASSWORD} characters. Anywhere else you are signed in will be signed out.</p>
      {error && <p className="scv-resume-err" role="alert">{error}</p>}
      <button className="scv-primary" type="submit" disabled={busy || !current || next.length < MIN_PASSWORD || !confirm}>{busy ? 'Saving…' : 'Change password'}</button>
      <button className="scv-ghost" type="button" onClick={close}>Cancel</button>
    </form>
  );
}
