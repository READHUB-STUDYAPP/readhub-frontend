import { useCallback, useEffect, useMemo, useState } from 'react';
import { FiAlertTriangle, FiSearch, FiShield } from 'react-icons/fi';

import AdminShell from '../../Components/AdminShell';
import { AdminPager, AdminTable } from '../../Components/AdminTable';
import { adminApi, timeAgo } from '../../services/admin';

/**
 * Who did what, and from where.
 *
 * Read-only, and the screen says so rather than leaving it to be discovered:
 * there is nothing here to edit or remove an entry, because a trail an
 * administrator can tidy is worth nothing in the one case it exists for.
 *
 * The filters come from the server's declared catalogue, not from what
 * happens to be in the collection. A filter built from existing rows cannot
 * offer "community deleted" until a community has been deleted -- and
 * somebody checking whether one ever was is exactly who needs that option.
 */

const COLUMNS = ['When', 'Who', 'Did what', 'To', 'From'];

/** Colour by what the entry is, not by how alarming it looks. */
const CATEGORY_TONE = {
  privileged: { bg: 'bg-brand/12', text: 'text-brand', label: 'Privileged' },
  money: { bg: 'bg-success/15', text: 'text-success', label: 'Money' },
  security: { bg: 'bg-warning/15', text: 'text-warning', label: 'Security' },
  activity: { bg: 'bg-surface-variant', text: 'text-ink-faint', label: 'Activity' },
};

function CategoryPill({ category }) {
  const tone = CATEGORY_TONE[category] ?? CATEGORY_TONE.activity;

  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-label_Small font-semibold ${tone.bg} ${tone.text}`}
    >
      {tone.label}
    </span>
  );
}

/** A failure is the thing worth spotting in a wall of rows. */
function ActionCell({ entry, labels }) {
  const failed = entry.outcome === 'failure';

  return (
    <div className="flex flex-col gap-1">
      <span className={`font-semibold ${failed ? 'text-danger' : 'text-ink'}`}>
        {labels[entry.action] ?? entry.action}
        {failed && ' — failed'}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <CategoryPill category={entry.category} />
        <code className="text-label_Small text-ink-faint">{entry.action}</code>
      </div>
    </div>
  );
}

export default function Audit() {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ page: 1, total: 0, totalPages: 1 });
  const [catalogue, setCatalogue] = useState({ categories: [], actions: [] });
  const [summary, setSummary] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [action, setAction] = useState('all');
  const [outcome, setOutcome] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  const labels = useMemo(
    () => Object.fromEntries(catalogue.actions.map((item) => [item.action, item.label])),
    [catalogue.actions],
  );

  // The action list narrows with the category, so the dropdown offers what is
  // actually reachable rather than everything at once.
  const actionOptions = useMemo(
    () =>
      category === 'all'
        ? catalogue.actions
        : catalogue.actions.filter((item) => item.category === category),
    [catalogue.actions, category],
  );

  useEffect(() => {
    adminApi.audit
      .filters()
      .then(setCatalogue)
      .catch(() => setCatalogue({ categories: [], actions: [] }));

    adminApi.audit.summary().then(setSummary).catch(() => setSummary(null));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await adminApi.audit.list({
        page,
        limit: 25,
        search,
        category,
        action,
        outcome,
        from: from || undefined,
        to: to || undefined,
      });
      setRows(result.rows);
      setMeta({ page: result.page, total: result.total, totalPages: result.totalPages });
      setError('');
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not load the audit log.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [page, search, category, action, outcome, from, to]);

  useEffect(() => {
    const timer = setTimeout(load, 300);
    return () => clearTimeout(timer);
  }, [load]);

  const change = (setter) => (value) => {
    setter(value);
    setPage(1);
  };

  return (
    <AdminShell title="Audit log">
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <p className="text-body_Medium text-ink-soft">
            Every privileged action, payment, and sign-in attempt.
          </p>
          <p className="flex items-center gap-2 text-label_Medium text-ink-faint">
            <FiShield size={13} aria-hidden="true" />
            Read-only. Entries cannot be edited or removed from here, by anyone.
          </p>
        </div>

        {summary && summary.failures > 0 && (
          <p className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4 text-body_Medium text-ink">
            <FiAlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
            <span>
              <strong className="font-semibold">
                {summary.failures} failed {summary.failures === 1 ? 'attempt' : 'attempts'}
              </strong>{' '}
              in the last 24 hours. Mostly sign-ins; filter by{' '}
              <button
                type="button"
                className="font-semibold text-brand underline"
                onClick={() => {
                  change(setOutcome)('failure');
                }}
              >
                failures only
              </button>{' '}
              to see them.
            </span>
          </p>
        )}

        {error && (
          <p className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-body_Medium text-danger">
            {error}
          </p>
        )}

        {/* ------------------------------------------------------ filters */}
        <div className="flex flex-col gap-3">
          <div className="flex h-11 min-w-0 items-center gap-2 rounded-full border border-line bg-surface px-4 focus-within:border-brand">
            <FiSearch size={16} className="shrink-0 text-ink-faint" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => change(setSearch)(event.target.value)}
              placeholder="Search by person, target or action"
              aria-label="Search the audit log"
              className="min-w-0 flex-1 bg-transparent text-body_Medium text-ink outline-none placeholder:text-ink-faint"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <select
              value={category}
              onChange={(event) => {
                change(setCategory)(event.target.value);
                // An action from the old category would filter to nothing.
                setAction('all');
              }}
              aria-label="Filter by category"
              className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
            >
              <option value="all">All categories</option>
              {catalogue.categories.map((item) => (
                <option key={item} value={item}>
                  {CATEGORY_TONE[item]?.label ?? item}
                </option>
              ))}
            </select>

            <select
              value={action}
              onChange={(event) => change(setAction)(event.target.value)}
              aria-label="Filter by action"
              className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
            >
              <option value="all">All actions</option>
              {actionOptions.map((item) => (
                <option key={item.action} value={item.action}>
                  {item.label}
                </option>
              ))}
            </select>

            <select
              value={outcome}
              onChange={(event) => change(setOutcome)(event.target.value)}
              aria-label="Filter by outcome"
              className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
            >
              <option value="all">Any outcome</option>
              <option value="success">Succeeded</option>
              <option value="failure">Failed</option>
            </select>

            <input
              type="date"
              value={from}
              onChange={(event) => change(setFrom)(event.target.value)}
              aria-label="From date"
              className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
            />

            <input
              type="date"
              value={to}
              onChange={(event) => change(setTo)(event.target.value)}
              aria-label="To date"
              className="h-11 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
            />
          </div>
        </div>

        {/* --------------------------------------------------------- rows */}
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          {loading ? (
            <div className="flex flex-col gap-2 p-4">
              {[0, 1, 2, 3, 4].map((key) => (
                <div key={key} className="h-14 animate-pulse rounded-lg bg-surface-variant" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-body_Medium text-ink-soft">
              Nothing matches those filters.
            </p>
          ) : (
            <>
              <AdminTable columns={COLUMNS}>
                {rows.map((entry) => (
                  <tr key={entry._id} className="text-body_Medium text-ink">
                    <td className="whitespace-nowrap px-4 py-3 align-top">
                      <span className="block">{timeAgo(entry.createdAt)}</span>
                      <span className="text-label_Small text-ink-faint">
                        {new Date(entry.createdAt).toLocaleString()}
                      </span>
                    </td>

                    <td className="px-4 py-3 align-top">
                      <span className="block font-semibold">{entry.actorName}</span>
                      {entry.actorRole && (
                        <span className="text-label_Small text-ink-faint">{entry.actorRole}</span>
                      )}
                    </td>

                    <td className="px-4 py-3 align-top">
                      <ActionCell entry={entry} labels={labels} />
                    </td>

                    <td className="px-4 py-3 align-top text-ink-soft">
                      {entry.targetLabel || entry.targetType || '—'}
                      {entry.metadata && Object.keys(entry.metadata).length > 0 && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-label_Small text-brand">
                            Details
                          </summary>
                          <pre className="mt-1 max-w-xs overflow-x-auto rounded bg-surface-variant p-2 text-label_Small text-ink-soft">
                            {JSON.stringify(entry.metadata, null, 2)}
                          </pre>
                        </details>
                      )}
                    </td>

                    <td className="px-4 py-3 align-top">
                      <span className="block tabular-nums text-ink-soft">{entry.ip || '—'}</span>
                    </td>
                  </tr>
                ))}
              </AdminTable>

              {/* The same rows as cards below the table's breakpoint. */}
              <ul className="flex flex-col divide-y divide-line lg:hidden">
                {rows.map((entry) => (
                  <li key={entry._id} className="flex flex-col gap-1.5 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <span
                        className={`font-semibold ${
                          entry.outcome === 'failure' ? 'text-danger' : 'text-ink'
                        }`}
                      >
                        {labels[entry.action] ?? entry.action}
                        {entry.outcome === 'failure' && ' — failed'}
                      </span>
                      <CategoryPill category={entry.category} />
                    </div>

                    <span className="text-label_Medium text-ink-soft">
                      {entry.actorName}
                      {entry.targetLabel ? ` · ${entry.targetLabel}` : ''}
                    </span>

                    <span className="text-label_Small text-ink-faint">
                      {timeAgo(entry.createdAt)}
                      {entry.ip ? ` · ${entry.ip}` : ''}
                    </span>
                  </li>
                ))}
              </ul>

              <AdminPager
                page={meta.page}
                totalPages={meta.totalPages}
                total={meta.total}
                onPage={setPage}
              />
            </>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
