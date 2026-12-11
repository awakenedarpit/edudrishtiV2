import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  CheckCheck,
  Filter,
  Loader2,
  RefreshCw,
  Settings,
} from 'lucide-react';
import {
  EmptyState,
  LoadingState,
  NotificationItemRow,
} from '../components/ui';
import { useAppContext } from '../context/AppContext';
import type { NotificationType } from '../types';

type ReadFilter = 'all' | 'false' | 'true';
type TypeFilter = 'ALL' | NotificationType;

const READ_FILTER_TABS: { value: ReadFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'false', label: 'Unread' },
  { value: 'true', label: 'Read' },
];

const TYPE_FILTER_OPTIONS: { value: TypeFilter; label: string }[] = [
  { value: 'ALL', label: 'All notification types' },
  { value: 'MATCH_REQUEST_RECEIVED', label: 'Match Request Received' },
  { value: 'MATCH_REQUEST_ACCEPTED', label: 'Match Request Accepted' },
  { value: 'MATCH_REQUEST_DECLINED', label: 'Match Request Declined' },
  { value: 'MATCH_REQUEST_CANCELLED', label: 'Match Request Cancelled' },
  { value: 'MATCH_REQUEST_EXPIRED', label: 'Match Request Expired' },
  { value: 'COLLABORATION_ACTIVATED', label: 'Collaboration Activated' },
  { value: 'SESSION_PROPOSED', label: 'Session Proposed' },
  { value: 'SESSION_CONFIRMED', label: 'Session Confirmed' },
  { value: 'SESSION_RESCHEDULED', label: 'Session Rescheduled' },
  { value: 'SESSION_CANCELLED', label: 'Session Cancelled' },
  { value: 'SESSION_COMPLETED', label: 'Session Completed' },
  { value: 'FEEDBACK_RECEIVED', label: 'Feedback Received' },
  { value: 'match', label: 'Peer Match (Legacy)' },
  { value: 'group_invite', label: 'Study Group (Legacy)' },
  { value: 'tutoring', label: 'Peer Tutoring (Legacy)' },
  { value: 'request_update', label: 'Request Update (Legacy)' },
];

export function NotificationsPage() {
  const navigate = useNavigate();
  const {
    currentUser,
    notifications,
    unreadNotificationCount,
    notificationsLoading,
    notificationsError,
    notificationPagination,
    loadNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
  } = useAppContext();

  const isAdmin =
    currentUser.role === 'ADMIN' || currentUser.role === 'SUPER_ADMIN';

  const [readFilter, setReadFilter] = useState<ReadFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [loadingMore, setLoadingMore] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    void loadNotifications({
      page: 1,
      limit: 20,
      isRead: readFilter,
      type: typeFilter,
    });
  }, [loadNotifications, readFilter, typeFilter]);

  const handleRefresh = () => {
    void loadNotifications({
      page: 1,
      limit: 20,
      isRead: readFilter,
      type: typeFilter,
    });
  };

  const handleLoadMore = async () => {
    if (
      loadingMore ||
      notificationsLoading ||
      notificationPagination.page >= notificationPagination.totalPages
    ) {
      return;
    }
    setLoadingMore(true);
    try {
      await loadNotifications({
        page: notificationPagination.page + 1,
        limit: notificationPagination.limit,
        isRead: readFilter,
        type: typeFilter,
        append: true,
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await deleteNotification(id);
    } finally {
      setDeletingId((prev) => (prev === id ? null : prev));
    }
  };

  const hasActiveFilters = readFilter !== 'all' || typeFilter !== 'ALL';
  const hasMore = notificationPagination.page < notificationPagination.totalPages;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Header Banner */}
      <section className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-gradient-hero p-5 shadow-[var(--shadow-card)] sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--color-primary)]/40 bg-[var(--color-bg-surface)] text-[var(--color-on-primary-container)] shadow-[var(--shadow-xs)]">
              <Bell className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-xl font-bold text-[var(--color-text-primary)] sm:text-2xl">
                  Notifications
                </h2>
                {unreadNotificationCount > 0 && (
                  <span className="inline-flex items-center rounded-full border border-[var(--color-accent)]/40 bg-[var(--color-accent-soft)] px-2.5 py-0.5 tabular-nums text-xs font-semibold text-[var(--color-on-tertiary-container)]">
                    {unreadNotificationCount} unread
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                Stay updated on peer match requests, study collaborations, session updates, and feedback.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(isAdmin ? '/admin/settings' : '/student/settings')}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-primary)] shadow-[var(--shadow-xs)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              Preferences
            </button>

            <button
              type="button"
              onClick={handleRefresh}
              disabled={notificationsLoading}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-primary)] shadow-[var(--shadow-xs)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${notificationsLoading && !loadingMore ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => void markAllNotificationsRead()}
              disabled={unreadNotificationCount === 0}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none cursor-pointer"
            >
              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Mark all read
            </button>
          </div>
        </div>
      </section>

      {/* Filters Toolbar */}
      <section className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter notifications by read status"
          className="inline-flex rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-1"
        >
          {READ_FILTER_TABS.map((tab) => {
            const active = readFilter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setReadFilter(tab.value)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors duration-[120ms] ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] cursor-pointer ${
                  active
                    ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] shadow-[var(--shadow-xs)]'
                    : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                {tab.label}
                {tab.value === 'false' && unreadNotificationCount > 0 && (
                  <span className="ml-1.5 rounded-full bg-[var(--color-bg-surface)]/85 px-1.5 py-0.2 tabular-nums text-[10px] font-bold text-[var(--color-text-primary)]">
                    {unreadNotificationCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex items-center">
            <Filter
              className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--color-text-muted)]"
              aria-hidden="true"
            />
            <select
              aria-label="Filter notifications by type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] py-1.5 pl-8 pr-4 text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
            >
              {TYPE_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <span className="tabular-nums text-xs text-[var(--color-text-muted)]">
            {notificationPagination.total > 0
              ? `Showing ${notifications.length} of ${notificationPagination.total}`
              : `${notifications.length} items`}
          </span>
        </div>
      </section>

      {/* Error State */}
      {notificationsError && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/65 p-4 text-sm text-[var(--color-on-error-container)] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Unable to load notifications</p>
              <p className="mt-0.5 text-xs opacity-90">{notificationsError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--color-error)]/35 bg-[var(--color-bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-error)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-error-container)] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {/* Loading / Empty / Notification List */}
      {notificationsLoading && !loadingMore && notifications.length === 0 ? (
        <LoadingState count={4} variant="list" />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-6 w-6" aria-hidden="true" />}
          title={
            readFilter === 'false'
              ? 'No unread notifications'
              : hasActiveFilters
                ? 'No matching notifications'
                : "You're all caught up"
          }
          description={
            readFilter === 'false'
              ? 'All of your peer connect alerts and session updates have been read.'
              : hasActiveFilters
                ? 'Try clearing your read status or notification type filters to view earlier activity.'
                : 'Notifications about peer match requests, collaborations, study sessions, and feedback will appear here.'
          }
          actionLabel={hasActiveFilters ? 'Reset filters' : undefined}
          onAction={
            hasActiveFilters
              ? () => {
                  setReadFilter('all');
                  setTypeFilter('ALL');
                }
              : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {notifications.map((item) => (
            <NotificationItemRow
              key={item.id}
              item={item}
              onMarkRead={(id) => void markNotificationRead(id)}
              onDelete={(id) => void handleDelete(id)}
              onNavigate={(path) => navigate(path)}
              deleting={deletingId === item.id}
            />
          ))}

          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => void handleLoadMore()}
                disabled={loadingMore || notificationsLoading}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-5 py-2 text-xs font-semibold text-[var(--color-text-primary)] shadow-[var(--shadow-card)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] disabled:opacity-60 cursor-pointer"
              >
                {loadingMore && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                {loadingMore ? 'Loading more...' : 'Load more notifications'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
