'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { HotelLoader } from '@/components/hotel-loader';

interface AuditLogItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: string;
  actor: {
    email: string;
    username: string;
    firstName: string;
    lastName: string;
  } | null;
  property: {
    name: string;
    code: string;
  } | null;
}

interface AuditLogResponse {
  items: AuditLogItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export default function AuditLogsPage() {
  const [data, setData] = useState<AuditLogResponse | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [previewLoader, setPreviewLoader] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback((silent = false) => {
    if (!silent) setLoading(true);
    apiFetch<AuditLogResponse>(`/audit-logs?page=${page}&limit=20`)
      .then(setData)
      .catch((err) => {
        if (!silent) setError(err instanceof ApiError ? err.message : 'Failed to load audit logs');
      })
      .finally(() => {
        if (!silent) setLoading(false);
      });
  }, [page]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useAutoRefresh(() => loadLogs(true), 15000);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Security &amp; Operations Audit Logs</h1>
          <p className="mt-1 text-sm text-slate-600">
            Immutable log of authentication, authorization, user, role, and property changes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPreviewLoader((prev) => !prev)}
          className="rounded-full border border-light-outline-variant bg-light-surface px-4 py-1.5 text-xs font-semibold text-light-on-surface hover:border-light-primary"
        >
          {previewLoader ? 'Show Audit Logs' : 'Preview Loader'}
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Entity</th>
              <th className="px-4 py-3">Property</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading || previewLoader ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  <HotelLoader label="Loading audit logs..." />
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  No audit events recorded yet.
                </td>
              </tr>
            ) : (
              data.items.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                    {log.action}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {log.actor
                      ? `${log.actor.firstName} ${log.actor.lastName} (${log.actor.username})`
                      : 'System'}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">
                    {log.entityType}
                    {log.entityId ? `:${log.entityId.slice(0, 8)}` : ''}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {log.property ? `${log.property.code}` : 'Org-wide'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data && data.pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>
            Page {data.pagination.page} of {data.pagination.totalPages} ({data.pagination.total}{' '}
            total)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 px-3 py-1 disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= data.pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-300 px-3 py-1 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
