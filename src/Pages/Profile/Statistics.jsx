import React, { useEffect, useMemo, useState } from 'react'
import { FiLock } from 'react-icons/fi'
import { ReadHubImages } from '../../assets/asset'
import { useNavigate } from 'react-router-dom'
import axiosConfig from '../../Util/axiosConfig'
import { apiEndpoints } from '../../Util/apiEndpoints'
import { useFiles } from '../../Context/FileContext'
import LockedStat from '../../Components/LockedStat'

/*
  Three of these badges are earned on figures the reader may not be shown.

  `streak7`, `streak30` and `hours1000` are decided by `safeBestStreak` and
  `totalHoursRead`, and both of those fall back to something harmless when
  the server withholds them -- the current streak, and zero. Harmless for a
  number on a tile, not harmless here: the fallbacks make a badge somebody
  genuinely earned render as one they have not. The reader is told they have
  never read a thousand hours, which is a statement about their life, made
  up out of a missing field.

  So a withheld badge reads as unknown rather than as unearned. Not shown as
  earned either -- we do not know that it was, and inventing it in the
  flattering direction is the same mistake pointing the other way.
*/
const WITHHELD_BADGES = ['streak7', 'streak30', 'hours1000']

const achievementCardClass = (achieved, unknown = false) =>
  `relative flex flex-col justify-center items-center gap-4 rounded-xl py-5 px-1 border transition-colors ${
    unknown
      ? 'bg-surface-variant border-dashed border-line'
      : achieved
        ? 'bg-yellow-50 border-yellow-200'
        : 'bg-brand-wash border-transparent'
  }`

/*
  One card, so the three that can be withheld are not three near-copies of
  this reasoning. The lock is marked `aria-hidden` and the real explanation
  goes in text a screen reader reads out, because a padlock glyph on its own
  says "locked" to somebody who can see it and nothing at all to somebody
  who cannot.
*/
const AchievementCard = ({ earned, unknown, icon, label }) => (
  <div className={achievementCardClass(earned, unknown)} title={unknown ? `${label} — a plan shows whether you have earned this` : undefined}>
    {unknown && (
      <FiLock className='absolute right-2 top-2 text-ink-faint' size={12} aria-hidden='true' />
    )}
    <span className={unknown ? 'opacity-40' : undefined}><img src={icon} alt="" /></span>
    <span className={unknown ? 'text-ink-faint' : undefined}>{label}</span>
    {unknown && <span className='sr-only'>Needs a plan to show whether you have earned this</span>}
  </div>
)

const Statistics = () => {

  const navigate = useNavigate()
  const { files, highlights: highlightMap, currentPage, readingGoal, liveReadingMinutes } = useFiles()

  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const totalHighlights = useMemo(() => {
    const entries = Object.values(highlightMap || {})
    return entries.reduce(
      (sum, items) => sum + (Array.isArray(items) ? items.length : 0),
      0,
    )
  }, [highlightMap])

  const totalBooks = Array.isArray(files) ? files.length : 0

  // Match Library.jsx "completed/reading" logic so Statistics aligns with what user sees in Library.
  const { completedFromLibrary, readingFromLibrary } = useMemo(() => {
    const list = Array.isArray(files) ? files : []
    let completedCount = 0
    let readingCount = 0

    list.forEach((b) => {
      const id = b?._id
      const pages = Number(b?.pages || 0)
      if (!id || !Number.isFinite(pages) || pages <= 0) return

      const page = Number(currentPage?.[id] ?? b?.lastPageRead ?? 0)
      if (!Number.isFinite(page)) return

      if (page >= pages) {
        completedCount += 1
      } else if (page > 0 && page < pages) {
        readingCount += 1
      }
    })

    return { completedFromLibrary: completedCount, readingFromLibrary: readingCount }
  }, [files, currentPage])

  useEffect(() => {
    const fetchStats = async () => {
      try {
        setLoading(true)
        const response = await axiosConfig.get(apiEndpoints.BOOK_STATS)
        setStats(response.data)
        setError(null)
      } catch (err) {
        console.error('Error fetching statistics:', err)
        setError('Failed to load statistics')
        setStats(null)
      } finally {
        setLoading(false)
      }
    }

    fetchStats();
  }, [])

  const dailyGoal = stats?.dailyGoal ?? readingGoal ?? 30
  const todayReadingMinutes = (stats?.todayReadingMinutes ?? 0) + (liveReadingMinutes || 0)
  const totalHoursRead = stats?.totalHoursRead ?? 0
  const currentStreak = stats?.currentStreak ?? 0
  const bestStreak = stats?.bestStreak ?? 0

  /*
    Which of these figures the reader is actually allowed to see.

    The server omits the lifetime total and the best-ever streak when
    `insights.advancedStatistics` is not theirs, and sets `advanced: false` to
    say that is what happened. Only an explicit false locks anything: while
    the request is still out, or if it failed, `stats` is null and the screen
    stays as it was. Flashing a padlock over somebody's own reading history
    because a request was slow would be the worse of the two mistakes.
  */
  const statsWithheld = stats?.advanced === false
  const completedBooks = completedFromLibrary
  const currentlyReading = readingFromLibrary

  const weekLabels = useMemo(() => ['Mon', 'Tue', 'Wed', 'Thur', 'Fri', 'Sat', 'Sun'], [])
  const weekMinutes = Array.isArray(stats?.weekMinutes) && stats.weekMinutes.length === 7
    ? stats.weekMinutes
    : Array.from({ length: 7 }, () => 0)
  const weekMax = Math.max(dailyGoal, ...weekMinutes, 1)

  const todayProgressPct =
    dailyGoal > 0 ? Math.min(100, Math.round((todayReadingMinutes / dailyGoal) * 100)) : 0

  const completedPct =
    totalBooks > 0 ? Math.min(100, Math.round((completedBooks / totalBooks) * 100)) : 0

  const readingPct =
    totalBooks > 0 ? Math.min(100, Math.round((currentlyReading / totalBooks) * 100)) : 0

  // Guard against any temporary backend/client mismatch where bestStreak hasn't caught up yet.
  const safeBestStreak = Math.max(bestStreak, currentStreak)
  const streakPct =
    safeBestStreak > 0
      ? Math.min(100, Math.round((currentStreak / safeBestStreak) * 100))
      : 0
  // Ensure tiny streak percentages are still visible.
  const streakBarPct =
    !loading && currentStreak > 0 && streakPct === 0 ? 2 : streakPct

  const achievements = useMemo(() => {
    const hours = Number(totalHoursRead || 0)
    const highlightsCount = Number(totalHighlights || 0)

    return {
      firstBook: completedBooks >= 1,
      streak7: safeBestStreak >= 7,
      highlights100: highlightsCount >= 100,
      books10: completedBooks >= 10,
      streak30: safeBestStreak >= 30,
      hours1000: Number.isFinite(hours) && hours >= 1000,
      // Which of the above were decided on figures the reader was not shown.
      unknown: statsWithheld ? WITHHELD_BADGES : [],
    }
  }, [completedBooks, safeBestStreak, totalHoursRead, totalHighlights, statsWithheld])


  return (
    <>
    <div  className='p-5 bg-page min-h-screen'>
        <div className='flex flex-row gap-2 items-center justify-start mt-5'>
            <span onClick={() => navigate("/profile")}><img src={ReadHubImages.BackwardArrow} alt="" /></span>
             <span className='text-2xl font-medium'>Statistics</span>
        </div>

        {error && (
          <div className='mt-4 bg-danger/10 text-danger border border-red-200 rounded-lg p-3'>
            {error}
          </div>
        )}

        <div className="cards grid grid-cols-2 gap-4 mt-10">
            <div className='flex flex-col gap-3 bg-surface p-5 rounded-lg'>
                <span><img src={ReadHubImages.bookIcon} alt="" className='w-6 h-6' /></span>
                <span className='font-semibold text-xl'>{loading ? '...' : completedBooks}</span>
                <span className='font-light'>Books Read</span>
            </div>
            {statsWithheld ? (
              <LockedStat label="Total Hours" />
            ) : (
              <div className='flex flex-col gap-3 bg-surface p-5 rounded-lg'>
                  <span><img src={ReadHubImages.timeIcon} alt=""  className='w-6 h-6'/></span>
                  <span className='font-semibold text-xl'>{loading ? '...' : `${totalHoursRead}h`}</span>
                  <span className='font-light'>Total Hours</span>
              </div>
            )}
            <div className='flex flex-col gap-3 bg-surface p-5 rounded-lg'>
                <span><img src={ReadHubImages.fireIcon} alt="" className='w-6 h-8' /></span>
                <span className='font-semibold text-xl'>{loading ? '...' : currentStreak}</span>
                <span className='font-light'>Day Streak</span>
            </div>
            <div className='flex flex-col gap-3 bg-surface p-5 rounded-lg'>
                <span><img src={ReadHubImages.highlightIcon} alt="" className='w-8 h-8' /></span>
                <span className='font-semibold text-xl'>{totalHighlights}</span>
                <span className='font-light'>Highlights</span>
            </div>
        </div>


        <div className="card mt-10 bg-brand flex flex-col gap-5 p-5 rounded-2xl justify-start items-start w-full">
            <div className='flex flex-row justify-between w-full items-center'>
                <div className='flex flex-row items-center justify-center gap-2'>
                    <span><img src={ReadHubImages.circlesIcon} alt="" /></span>
                    <span className='text-white text-lg'>Daily Reading Goal</span>
                </div>
                <div><span><img src={ReadHubImages.ForwardArrow} alt="" /></span></div>
            </div>
            <div className='flex flex-col gap-1 w-full justify-start items-start'>
                <div className='flex flex-row justify-between items-center gap-3 w-full'>
                    <span className='text-white text-sm'>Today's Progress</span>
                    <span className='text-white text-sm whitespace-nowrap tabular-nums'>{loading ? '.../...' : `${Math.round(todayReadingMinutes)}/${dailyGoal}min`}</span>
                </div>
                <div className="w-full h-3 bg-brand-wash mt-5 rounded-lg overflow-hidden">
                  <div
                    className="h-full bg-brand-strong rounded-lg transition-all duration-300"
                    style={{ width: `${todayProgressPct}%` }}
                  />
                </div>
            </div>
        </div>

        <div className="card flex flex-col gap-8 px-4 py-8 bg-surface rounded-2xl mt-10">
            <div className='flex flex-row gap-2 items-center justify-start'>
                <span><img src={ReadHubImages.calendarIcon} alt="" /></span>
                <span className='text-xl font-medium'>This week</span>
            </div>
            <div className='flex flex-row w-full items-end justify-between gap-2 h-32'>
              {weekLabels.map((label, idx) => {
                const minutes = Number(weekMinutes[idx] || 0)
                const metGoal = minutes >= dailyGoal
                const height = Math.max(10, Math.round((minutes / weekMax) * 110))

                return (
                  <div key={label} className='flex flex-col items-center justify-end gap-2 flex-1'>
                    <div
                      className={`${metGoal ? 'bg-brand' : 'bg-blue-300'} w-full max-w-[44px] rounded-t-3xl transition-all duration-300`}
                      style={{ height: `${height}px` }}
                      title={loading ? '' : `${minutes} min`}
                    />
                    <span className='text-sm text-ink-soft'>{label}</span>
                  </div>
                )
              })}
            </div>
            <div className='flex flex-row gap-4 items-center justify-center'>
                <div className='flex flex-row gap-2 justify-center items-center'>
                    <div className='p-2 w-2 h-2 rounded bg-brand'><span></span></div>
                    <span className='text-sm'>Goal met</span>
                </div>
                <div className='flex flex-row gap-2 justify-center items-center'>
                    <div className='p-2 w-2 h-2 rounded bg-blue-300'><span></span></div>
                    <span className='text-ink-soft text-sm'>Under goal</span>
                </div>
            </div>
        </div>

        <div className="card mt-10 bg-surface px-6 py-8 rounded-lg flex flex-col justify-start items-start gap-4">
            <div className='flex flex-row gap-4 justify-start items-center'>
                <span><img src={ReadHubImages.progressIcon} alt="" className='w-6 h-4' /></span>
                <span className='text-xl font-semibold text-ink-soft'>Reading Progress</span>
            </div>
            <div className='flex flex-col gap-3 justify-start items-start w-full mt-3'>
                <div className='flex flex-row w-full justify-between items-center'>
                    <span className='text-ink-faint'>Completed books</span>
                    <span className='text-ink-faint'>{loading ? '...' : completedBooks}</span>
                </div>
                <div className='h-3 rounded-xl bg-surface-variant w-full overflow-hidden'>
                  <div className='h-full bg-brand rounded-xl' style={{ width: `${completedPct}%` }} />
                </div>
            </div>
            <div className='flex flex-col gap-3 justify-start items-start w-full'>
                <div className='flex flex-row w-full justify-between items-center'>
                    <span className='text-ink-faint'>Currently Reading</span>
                    <span className='text-ink-faint'>{loading ? '...' : currentlyReading}</span>
                </div>
                <div className='h-3 rounded-xl bg-surface-variant w-full overflow-hidden'>
                  <div className='h-full bg-blue-300 rounded-xl' style={{ width: `${readingPct}%` }} />
                </div>
            </div>
            {/*
              Withheld, the bar has to go with the number.

              `safeBestStreak` falls back to the current streak, so a bar
              drawn from it would sit at 100% and tell the reader they are on
              their best run ever — a claim invented from the absence of the
              only figure that could support it.
            */}
            <div className='flex flex-col gap-3 justify-start items-start w-full'>
                <div className='flex flex-row w-full justify-between items-center gap-3'>
                    <span className='text-ink-faint'>Best Streak</span>
                    {statsWithheld ? (
                      <span className='flex items-center gap-1.5 text-ink-faint text-sm'>
                        <FiLock size={12} aria-hidden="true" /> Part of a plan
                      </span>
                    ) : (
                      <span className='text-ink-faint'>{loading ? '...' : `${safeBestStreak} days`}</span>
                    )}
                </div>
                {!statsWithheld && (
                  <div className='h-3 rounded-xl bg-surface-variant w-full overflow-hidden'>
                    <div
                      className='h-full bg-brand rounded-xl transition-all duration-300'
                      style={{ width: `${loading ? 0 : streakBarPct}%` }}
                    />
                  </div>
                )}
            </div>
        </div>

        <div className="card bg-surface rounded-2xl mt-10 mb-20 px-3 py-5 flex flex-col gap-10">
            <div className='flex flex-row gap-4 justify-start items-center'>
                <span><img src={ReadHubImages.achievementIcon} alt="" className='w-4 h-6' /></span>
                <span className='text-xl font-semibold'>Achievements</span>
            </div>

            <div className="cards  grid grid-cols-3 gap-2">
                <AchievementCard earned={achievements.firstBook} icon={ReadHubImages.bookAchievementIcon} label="First Book" />
                <AchievementCard
                  earned={achievements.streak7}
                  unknown={achievements.unknown.includes('streak7')}
                  icon={ReadHubImages.fireStreakIcon}
                  label="7 Day Streak"
                />
                <AchievementCard earned={achievements.highlights100} icon={ReadHubImages.starHighlightIcon} label="100 Highlights" />
                <AchievementCard earned={achievements.books10} icon={ReadHubImages.booksIcon} label="10 Books" />
                <AchievementCard
                  earned={achievements.streak30}
                  unknown={achievements.unknown.includes('streak30')}
                  icon={ReadHubImages.streakTrophyIcon}
                  label="30 Day Streak"
                />
                <AchievementCard
                  earned={achievements.hours1000}
                  unknown={achievements.unknown.includes('hours1000')}
                  icon={ReadHubImages.diamondIcon}
                  label="1000 Hours"
                />
            </div>
        </div>
    </div>
    </>
  )
}

export default Statistics
