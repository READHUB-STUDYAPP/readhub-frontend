import { useCallback, useEffect, useState } from 'react';
import { FiAlertTriangle, FiSearch } from 'react-icons/fi';

import AdminShell from '../../Components/AdminShell';
import { AdminPager, AdminTable } from '../../Components/AdminTable';
import { adminApi, formatMoney, timeAgo } from '../../services/admin';

/**
 * Who is subscribed.
 *
 * The billing overview counts; this names. "Twelve active" is not an answer
 * when somebody writes in asking why they were charged, or when you need to
 * know which accounts a price change will actually touch.
 *
 * Paged on the server rather than filtered in the browser, because this list
 * grows with the business and the day it matters most is the day it is
 * longest.
 */

const COLUMNS = ['Subscriber', 'Plan', 'Status', 'Renews', 'Started', ''];

/*
  Status reads as a word and a colour, never colour alone -- the difference
  between "paying" and "about to stop paying" should not depend on being able
  to tell two shades apart.
*/
const STATUS = {
  active: { label: 'Active', cls: 'bg-success/15 text-success' },
  past_due: { label: 'Renewal failing', cls: 'bg-warning/15 text-warning' },
  cancelling: { label: 'Cancelling', cls: 'bg-surface-variant text-ink-soft' },
  expired: { label: 'Expired', cls: 'bg-surface-variant text-ink-faint' },
};

function StatusPill({ status }) {
  const tone = STATUS[status] ?? STATUS.expired;
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-label_Small font-semibold ${tone.cls}`}
    >
      {tone.label}
    </span>
  );
}

function renewsText(row) {
  if (!row.currentPeriodEnd) return '—';
  const when = new Date(row.currentPeriodEnd);
  if (row.status === 'cancelling') return `Ends ${when.toLocaleDateString()}`;
  if (row.status === 'expired') return `Ended ${when.toLocaleDateString()}`;
  return when.toLocaleDateString();
}

export default function Subscriptions() {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ page: 1, total: 0, totalPages: 1 });
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [status, setStatus] = useState('all');
  const [plan, setPlan] = useState('all');
  const [uncancellable, setUncancellable] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    adminApi.billing
      .plans()
      .then(setPlans)
      .catch(() => setPlans([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await adminApi.billing.subscriptions({
        page,
        limit: 25,
        status,
        plan,
        uncancellable: uncancellable ? 'true' : undefined,
      });
      setRows(result.rows);
      setMeta({ page: result.page, total: result.total, totalPages: result.totalPages });
      setError('');
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not load subscriptions.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [page, status, plan, uncancellable]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  const change = (setter) => (value) => {
    setter(value);
    setPage(1);
  };

  /*
    Search narrows the page in hand rather than asking the server.

    Deliberate: the server pages by status and plan, and adding a text index
    over subscriber names would mean denormalising them onto the subscription
    -- which would then show a renamed account's old name forever.
  */
  const visible = search.trim()
    ? rows.filter((row) => {
        const q = search.trim().toLowerCase();
        return (
          (row.subscriber?.name ?? '').toLowerCase().includes(q) ||
          (row.subscriber?.email ?? '').toLowerCase().includes(q)
        );
      })
    : rows;

  const stuck = rows.filter((row) => !row.cancellable).length;

  return (
    <AdminShell title="Subscriptions">
      <div className="flex flex-col gap-5">
        <p className="text-body_Medium text-ink-soft">
          Everyone currently paying, and everyone who recently stopped.
        </p>

        {error && (
          <p className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-body_Medium text-danger">
            {error}
          </p>
        )}

        {!loading && stuck > 0 && !uncancellable && (
          <p className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4 text-body_Medium text-ink">
            <FiAlertTriangle
              size={18}
              className="mt-0.5 shrink-0 text-warning"
              aria-hidden="true"
            />
            <span>
              <strong className="font-semibold">
                {stuck} on this page cannot be cancelled from here.
              </strong>{' '}
              Flutterwave has not told us their subscription id yet, so neither the subscriber nor
              you can stop the renewal. It is retried automatically.{' '}
              <button
                type="button"
                className="font-semibold text-brand underline"
                onClick={() => change(setUncancellable)(true)}
              >
                Show only those
              </button>
            </span>
          </p>
        )}

        {/* -------------------------------------------------------- filters */}
        <div className="flex flex-col gap-3">
          <div className="flex h-11 min-w-0 items-center gap-2 rounded-full border border-line bg-surface px-4 focus-within:border-brand">
            <FiSearch size={16} className="shrink-0 text-ink-faint" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search this page by name or email"
              aria-label="Search subscribers on this page"
              className="min-w-0 flex-1 bg-transparent text-body_Medium text-ink outline-none placeholder:text-ink-faint"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <select
              value={status}
              onChange={(event) => change(setStatus)(event.target.value)}
              aria-label="Filter by status"
              className="h-11 min-w-0 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
            >
              <option value="all">Any status</option>
              {Object.entries(STATUS).map(([key, tone]) => (
                <option key={key} value={key}>
                  {tone.label}
                </option>
              ))}
            </select>

            <select
              value={plan}
              onChange={(event) => change(setPlan)(event.target.value)}
              aria-label="Filter by plan"
              className="h-11 min-w-0 rounded-lg border border-line bg-surface px-3 text-body_Medium text-ink outline-none focus:border-brand"
            >
              <option value="all">Any plan</option>
              {plans.map((item) => (
                <option key={item._id} value={item._id}>
                  {item.name}
                </option>
              ))}
            </select>

            <label className="flex h-11 min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border border-line bg-surface px-3">
              <input
                type="checkbox"
                checked={uncancellable}
                onChange={(event) => change(setUncancellable)(event.target.checked)}
                className="h-4 w-4 shrink-0 accent-[var(--brand-500)]"
              />
              <span className="min-w-0 truncate text-body_Medium text-ink">
                Cannot be cancelled
              </span>
            </label>
          </div>
        </div>

        {/* ----------------------------------------------------------- rows */}
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          {loading ? (
            <div className="flex flex-col gap-2 p-4">
              {[0, 1, 2, 3, 4].map((key) => (
                <div key={key} className="h-14 animate-pulse rounded-lg bg-surface-variant" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <p className="p-8 text-center text-body_Medium text-ink-soft">
              {rows.length === 0
                ? 'Nobody matches those filters yet.'
                : `Nothing on this page matches “${search}”.`}
            </p>
          ) : (
            <>
              <AdminTable columns={COLUMNS}>
                {visible.map((row) => (
                  <tr key={row._id} className="text-body_Medium text-ink">
                    <td className="px-4 py-3 align-top">
                      <span className="block font-semibold">{row.subscriber?.name}</span>
                      <span className="text-label_Small text-ink-faint">
                        {row.subscriber?.email ?? row.subscriber?.type}
                      </span>
                    </td>

                    <td className="px-4 py-3 align-top">
                      <span className="block">{row.plan?.name ?? '—'}</span>
                      {row.plan && (
                        <span className="text-label_Small tabular-nums text-ink-faint">
                          {formatMoney(row.plan.amountMinor, row.plan.currency)} /{' '}
                          {row.plan.interval}
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3 align-top">
                      <StatusPill status={row.status} />
                    </td>

                    <td className="whitespace-nowrap px-4 py-3 align-top text-ink-soft">
                      {renewsText(row)}
                    </td>

                    <td className="whitespace-nowrap px-4 py-3 align-top text-ink-soft">
                      {row.startedAt ? timeAgo(row.startedAt) : '—'}
                    </td>

                    <td className="px-4 py-3 align-top">
                      {!row.cancellable && (
                        <span className="whitespace-nowrap text-label_Small font-semibold text-warning">
                          Cannot cancel
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </AdminTable>

              {/* The same rows as cards below the table's breakpoint. */}
              <ul className="flex flex-col divide-y divide-line lg:hidden">
                {visible.map((row) => (
                  <li key={row._id} className="flex flex-col gap-1.5 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-ink">
                          {row.subscriber?.name}
                        </span>
                        <span className="block truncate text-label_Small text-ink-faint">
                          {row.subscriber?.email ?? row.subscriber?.type}
                        </span>
                      </span>
                      <StatusPill status={row.status} />
                    </div>

                    <span className="text-label_Medium text-ink-soft">
                      {row.plan?.name ?? '—'}
                      {row.plan
                        ? ` · ${formatMoney(row.plan.amountMinor, row.plan.currency)} / ${row.plan.interval}`
                        : ''}
                    </span>

                    <span className="text-label_Small text-ink-faint">
                      {renewsText(row)}
                      {row.startedAt ? ` · started ${timeAgo(row.startedAt)}` : ''}
                    </span>

                    {!row.cancellable && (
                      <span className="text-label_Small font-semibold text-warning">
                        Cannot be cancelled from here
                      </span>
                    )}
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
