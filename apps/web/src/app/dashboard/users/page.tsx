'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSION_CODES } from '@hrms/shared';
import { Eye, EyeOff, Plus, Search, UserCheck, UserX } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { HotelLoader } from '@/components/hotel-loader';

interface StaffAssignment {
  id: string;
  propertyId: string | null;
  propertyName: string | null;
  propertyCode: string | null;
  roleId: string;
  roleCode: string;
  roleName: string;
}

interface StaffUser {
  id: string;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  assignments: StaffAssignment[];
}

interface RoleOption {
  id: string;
  code: string;
  name: string;
}

interface PropertyOption {
  id: string;
  code: string;
  name: string;
}

export default function UsersPage() {
  const { user: currentUser, hasPermission } = useAuth();
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [properties, setProperties] = useState<PropertyOption[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [formEmail, setFormEmail] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formFirstName, setFormFirstName] = useState('');
  const [formLastName, setFormLastName] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formRoleId, setFormRoleId] = useState('');
  const [formPropertyId, setFormPropertyId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [issuedCredentials, setIssuedCredentials] = useState<{
    email: string;
    username: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  const canManage = hasPermission(PERMISSION_CODES.USER_MANAGE);

  const loadUsers = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (roleFilter) qs.set('roleCode', roleFilter);
      const query = qs.toString() ? `?${qs.toString()}` : '';
      const list = await apiFetch<StaffUser[]>(`/users${query}`);
      setUsers(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load staff users');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [search, roleFilter]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  useAutoRefresh(() => loadUsers(true), 15000);

  useEffect(() => {
    if (hasPermission(PERMISSION_CODES.ROLE_VIEW)) {
      apiFetch<RoleOption[]>('/roles')
        .then((list) => {
          setRoles(list);
          if (list.length > 0 && !formRoleId) {
            setFormRoleId(list[0].id);
          }
        })
        .catch(() => undefined);
    }
    if (hasPermission(PERMISSION_CODES.PROPERTY_VIEW)) {
      apiFetch<PropertyOption[]>('/properties')
        .then(setProperties)
        .catch(() => undefined);
    }
  }, [hasPermission, formRoleId]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          email: formEmail,
          username: formUsername,
          firstName: formFirstName,
          lastName: formLastName,
          password: formPassword,
          assignments: [
            {
              roleId: formRoleId,
              propertyId: formPropertyId || null,
            },
          ],
        }),
      });
      setIssuedCredentials({
        email: formEmail,
        username: formUsername,
        password: formPassword,
      });
      setCopiedCreds(false);
      setShowCreate(false);
      setFormEmail('');
      setFormUsername('');
      setFormFirstName('');
      setFormLastName('');
      setFormPassword('');
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create user');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (staff: StaffUser) => {
    if (resetPasswordVal.length < 8) return;
    setError(null);
    try {
      await apiFetch(`/users/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ password: resetPasswordVal }),
      });
      setIssuedCredentials({
        email: staff.email,
        username: staff.username,
        password: resetPasswordVal,
      });
      setCopiedCreds(false);
      setResetUserId(null);
      setResetPasswordVal('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reset password');
    }
  };

  const handleToggleActive = async (staff: StaffUser) => {
    setError(null);
    try {
      if (staff.isActive) {
        await apiFetch(`/users/${staff.id}/deactivate`, { method: 'POST' });
      } else {
        await apiFetch(`/users/${staff.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ isActive: true }),
        });
      }
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update user status');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Staff &amp; Users</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage authorized personnel, role assignments, and property scoping.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            Add Staff User
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {issuedCredentials && (
        <div className="rounded-2xl border border-success/40 bg-success/10 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wide text-success">
              Staff Login Credentials (Shown Once — Copy Now)
            </div>
            <div className="font-mono text-xs text-light-on-surface flex flex-wrap gap-4">
              <span>
                Email: <strong>{issuedCredentials.email}</strong>
              </span>
              <span>
                Username: <strong>{issuedCredentials.username}</strong>
              </span>
              <span>
                Password: <strong>{issuedCredentials.password}</strong>
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(
                  `Email: ${issuedCredentials.email}\nUsername: ${issuedCredentials.username}\nPassword: ${issuedCredentials.password}`,
                );
                setCopiedCreds(true);
              }}
              className="px-3.5 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
            >
              {copiedCreds ? 'Copied!' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => setIssuedCredentials(null)}
              className="px-3 py-1.5 rounded-full border border-light-outline-variant bg-light-surface text-xs font-semibold"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {showCreate && canManage && (
        <form
          onSubmit={handleCreateUser}
          autoComplete="off"
          className="rounded-2xl border border-light-outline-variant bg-light-surface p-5 shadow-sm"
        >
          <h2 className="text-sm font-bold text-slate-900">Create Staff Account</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">First Name</label>
              <input
                type="text"
                required
                value={formFirstName}
                onChange={(e) => setFormFirstName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Last Name</label>
              <input
                type="text"
                required
                value={formLastName}
                onChange={(e) => setFormLastName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Email</label>
              <input
                type="email"
                name="staff-email"
                autoComplete="off"
                required
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Username</label>
              <input
                type="text"
                name="staff-username"
                autoComplete="off"
                required
                value={formUsername}
                onChange={(e) => setFormUsername(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Temporary Password (min 8 chars)
              </label>
              <div className="relative mt-1">
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="staff-temp-password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 pr-10 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Role</label>
              <select
                required
                value={formRoleId}
                onChange={(e) => setFormRoleId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Property Scope
              </label>
              <select
                value={formPropertyId}
                onChange={(e) => setFormPropertyId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Organization-wide</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                !formFirstName.trim() ||
                !formLastName.trim() ||
                !formEmail.trim() ||
                !formUsername.trim() ||
                formPassword.length < 8 ||
                !formRoleId
              }
              className="rounded-full bg-light-primary px-5 py-2 text-sm font-semibold text-light-on-primary transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {submitting ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search by name, email, or username..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-brand-600 focus:outline-none"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Roles</option>
          {roles.map((r) => (
            <option key={r.id} value={r.code}>
              {r.name}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Staff Member</th>
              <th className="px-4 py-3">Username</th>
              <th className="px-4 py-3">Role &amp; Property Scope</th>
              <th className="px-4 py-3">Status</th>
              {canManage && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  <HotelLoader label="Loading users..." />
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  No matching staff users found.
                </td>
              </tr>
            ) : (
              users.map((staff) => (
                <tr key={staff.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {staff.firstName} {staff.lastName}
                    </div>
                    <div className="text-xs text-slate-500">{staff.email}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">{staff.username}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {staff.assignments.map((a) => (
                        <span
                          key={a.id}
                          className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700"
                        >
                          <span className="font-semibold">{a.roleCode}</span>
                          {a.propertyCode ? ` · ${a.propertyCode}` : ' · Org-wide'}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                        staff.isActive
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {staff.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {resetUserId === staff.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="password"
                              placeholder="New pass (8+)"
                              value={resetPasswordVal}
                              onChange={(e) => setResetPasswordVal(e.target.value)}
                              className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                            />
                            <button
                              type="button"
                              disabled={resetPasswordVal.length < 8}
                              onClick={() => handleResetPassword(staff)}
                              className="rounded-full bg-light-primary px-2.5 py-1 text-[11px] font-semibold text-light-on-primary disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetUserId(null);
                                setResetPasswordVal('');
                              }}
                              className="rounded-full border border-slate-300 px-2 py-1 text-[11px] font-medium"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setResetUserId(staff.id);
                              setResetPasswordVal('');
                            }}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Reset Password
                          </button>
                        )}
                        {staff.id !== currentUser?.id && (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(staff)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            {staff.isActive ? (
                              <>
                                <UserX className="h-3.5 w-3.5 text-red-600" />
                                Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                                Reactivate
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
