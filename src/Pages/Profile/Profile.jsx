import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ReadHubImages } from '../../assets/asset';
import { useNavigate } from 'react-router-dom';
import ProfilePhotoSelector from '../../Components/ProfilePhotoSelector';
import { apiEndpoints } from '../../Util/apiEndpoints';
import axiosConfig from '../../Util/axiosConfig';
import { useFiles } from '../../Context/FileContext';
import ThemeToggle from '../../Components/ThemeToggle';
import Achievements from '../../Components/Achievements';
import LockedStat from '../../Components/LockedStat';
import PlanBadge from '../../Components/PlanBadge';

const Profile = () => {
    const [image, setImage] = useState(null);
    const [user, setUser] = useState(null);
    const fileInputRef = useRef(null);
    const navigate = useNavigate();
    const { files, highlights: highlightMap, currentPage, readingGoal, liveReadingMinutes } = useFiles()
    const [stats, setStats] = useState(null)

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

    const completedBooks = completedFromLibrary
    const currentlyReading = readingFromLibrary

    const totalBooks = Array.isArray(files) ? files.length : 0;

    const totalHighlights = useMemo(() => {
        const entries = Object.values(highlightMap || {})
        return entries.reduce(
          (sum, items) => sum + (Array.isArray(items) ? items.length : 0),
          0,
        )
      }, [highlightMap])

    useEffect(() => {
        const fetchUserProfile = async () => {
            try {
                const { data } = await axiosConfig.get(apiEndpoints.USER_PROFILE);
                setUser(data.user);
                setImage(data.user.profilePicture);
            } catch (error) {
                console.error('Error fetching user profile:', error);
            }
        };
        fetchUserProfile();
    }, []);

    useEffect(() => {
        const fetchStats = async () => {
            try {
                const response = await axiosConfig.get(apiEndpoints.BOOK_STATS)
                setStats(response.data)
            } catch (error) {
                console.error('Error fetching book stats:', error)
            }
        }
        fetchStats()
    }, [])

    const dailyGoal = stats?.dailyGoal ?? readingGoal ?? 30
    const todayMinutes = (stats?.todayReadingMinutes ?? 0) + (liveReadingMinutes || 0)
    const todayMinutesRounded = Math.max(0, Math.round(todayMinutes))
    const todayProgressPct =
        dailyGoal > 0 ? Math.min(100, Math.round((todayMinutes / dailyGoal) * 100)) : 0

    const handleLogout = () => {
        localStorage.clear();
        navigate('/login');
    };

    const handleImageUpload = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        
        const { default: axios } = await import('axios');

        try {
            // get a presigned PUT URL from the backend, then upload straight to storage
            const contentType = file?.type || 'image/jpeg';
            const ext = (file?.name?.split('.').pop() || contentType.split('/')[1] || 'jpg').toLowerCase();
            const { data: signatureData } = await axiosConfig.get(apiEndpoints.CLOUDINARY_SIGNATURE, {
                params: { ext, contentType },
            });

            if (!signatureData?.uploadUrl) {
                throw new Error('Backend did not provide an upload URL.');
            }

            await axios.put(signatureData.uploadUrl, file, {
                headers: { 'Content-Type': contentType },
            });

            const newProfilePicture = signatureData.publicUrl;

            // 3. Update user profile
            const { data: updatedUserData } = await axiosConfig.patch(apiEndpoints.UPDATE_PROFILE, {
                profilePicture: newProfilePicture,
            });

            setUser(updatedUserData.updatedUser);
            setImage(newProfilePicture);
        } catch (error) {
            // distinguish between authentication and cloudinary errors
            console.error('Error uploading image:', error);
            if (error.response && error.response.status === 401) {
                // if backend returned 401 while getting signature or refresh logic kicked in,
                // force logout so the user can re-authenticate
                console.warn('Unauthorized while uploading image, redirecting to login');
                handleLogout();
            }
        }
    };

    const handleEditIconClick = () => {
        fileInputRef.current.click();
    };

    return (
        <>
            <div className="p-5 bg-page min-h-screen">
                <div className="pageTitle">
                    <h1 className="text-2xl font-semibold text-left mt-10">Profile</h1>
                </div>
                <div className="card mt-5 flex items-start justify-start flex-col gap-5 p-5 bg-surface rounded-lg">
                    {/* An email is one long unbroken string, so the column it
                        sits in has to be allowed to shrink -- without `min-w-0`
                        a flex child refuses to go below its content width and
                        the address runs out of the card. The gap was also a
                        fixed 36px, which is a lot of a phone's width. */}
                    <div className="userDetails flex w-full flex-row items-center gap-4 sm:gap-9">
                        <div className="image relative shrink-0">
                            <span className="userimage w-20 h-20">
                                <ProfilePhotoSelector image={image} />
                            </span>
                            <input
                                type="file"
                                ref={fileInputRef}
                                onChange={handleImageUpload}
                                style={{ display: 'none' }}
                                accept="image/*"
                            />
                            <span
                                className="editIcon absolute bottom-0 right-0 p-2 bg-brand rounded-full items-center justify-center cursor-pointer"
                                onClick={handleEditIconClick}
                            >
                                <img src={ReadHubImages.EditIcon} alt="" />
                            </span>
                        </div>
                        <div className="userInfo flex min-w-0 flex-1 flex-col items-start justify-start">
                            {/* The plan sits on the name's own line, because
                                that is the thing it qualifies. Both can
                                shrink, so a long username and a long plan
                                name share the width instead of one of them
                                running out of the card. Nothing renders here
                                at all on the free plan. */}
                            <span className="flex w-full min-w-0 items-center gap-2">
                                <span className="username min-w-0 truncate text-lg font-medium">
                                    {user ? user.username : 'username'}
                                </span>
                                <PlanBadge />
                            </span>
                            <span
                                className="useremail w-full truncate text-sm text-ink-soft underline"
                                title={user?.email}
                            >
                                {user ? user.email : 'user@gmail.com'}
                            </span>
                        </div>
                    </div>
                </div>

                <div className="card mt-10 flex bg-surface rounded-lg justify-between flex-row gap-5 text-center items-center px-7 py-3">
                    <div className="flex flex-row justify-center items-center gap-5">
                        <div>
                            <img src={ReadHubImages.lightIcon} alt="" className="w-6 h-6" />
                        </div>
                        <div className="flex items-start justify-start gap-0.5 text-lg flex-col">
                            <span className="text-md font-medium">Appearance</span>
                            <span className="text-sm text-ink-soft">
                                Light, dark, or follow your browser
                            </span>
                        </div>
                    </div>
                    <ThemeToggle className="w-auto shrink-0" />
                </div>

                <div className="cards grid grid-cols-2 gap-4 mt-10">
                    <div className="flex flex-col gap-3 bg-surface p-5 rounded-lg">
                        <span>
                            <img src={ReadHubImages.bookIcon} alt="" className="w-6 h-6" />
                        </span>
                        <span className="font-semibold text-xl">{completedBooks}</span>
                        <span className="font-light">Books Read</span>
                    </div>
                    {/*
                        The same figure as the Statistics screen, and the same
                        reason it cannot simply be zeroed: the server omits a
                        lifetime total it will not show, so `?? 0` here turned
                        "we are not telling you" into "you have read nothing".
                    */}
                    {stats?.advanced === false ? (
                        <LockedStat label="Total Hours" />
                    ) : (
                        <div className="flex flex-col gap-3 bg-surface p-5 rounded-lg">
                            <span>
                                <img src={ReadHubImages.timeIcon} alt="" className="w-6 h-6" />
                            </span>
                            <span className="font-semibold text-xl">{stats?.totalHoursRead ?? 0}h</span>
                            <span className="font-light">Total Hours</span>
                        </div>
                    )}
                    <div className="flex flex-col gap-3 bg-surface p-5 rounded-lg">
                        <span>
                            <img src={ReadHubImages.fireIcon} alt="" className="w-6 h-8" />
                        </span>
                        <span className="font-semibold text-xl">{stats?.currentStreak ?? 0}</span>
                        <span className="font-light">Day Streak</span>
                    </div>
                    <div className="flex flex-col gap-3 bg-surface p-5 rounded-lg">
                        <span>
                            <img src={ReadHubImages.highlightIcon} alt="" className="w-8 h-8" />
                        </span>
                        <span className="font-semibold text-xl">{totalHighlights}</span>
                        <span className="font-light">Highlights</span>
                    </div>
                </div>

                <div className="mt-10">
                    <Achievements />
                </div>

                <div className="card mt-10 bg-brand flex flex-col gap-5 p-5 rounded-2xl justify-start items-start">
                    <div className="flex flex-row justify-between w-full items-center">
                        <div className="flex flex-row items-center justify-center gap-2">
                            <span>
                                <img src={ReadHubImages.circlesIcon} alt="" />
                            </span>
                            <span className="text-white text-lg">Daily Reading Goal</span>
                        </div>
                        <div>
                            <span>
                                <img src={ReadHubImages.ForwardArrow} alt="" />
                            </span>
                        </div>
                    </div>
                    <div className="flex flex-col gap-1 w-full">
                        {/* justify-between does the spacing; the gap-46 that
                            used to be here forced 184px between the two and
                            pushed the counter off the card on a phone. */}
                        <div className="flex flex-row justify-between items-center gap-3">
                            <span className="text-white text-sm">Today's Progress</span>
                            <span className="text-white text-sm whitespace-nowrap tabular-nums">
                                {todayMinutesRounded}/{dailyGoal}min
                            </span>
                        </div>
                        <div className="w-full h-3 bg-brand-wash mt-5 rounded-lg overflow-hidden">
                            <div
                                className="h-full bg-brand-strong rounded-lg transition-all duration-300"
                                style={{ width: `${todayProgressPct}%` }}
                            />
                        </div>
                    </div>
                </div>

                <div className="cards mt-10 flex flex-col gap-0.5 justify-center items-center">
                    <div onClick={() => navigate('/profile/settings')} className="card bg-surface flex rounded-t-xl flex-row justify-between w-full items-center p-5">
                        <div className="flex flex-row gap-2 items-center justify-start">
                            <span>
                                <img src={ReadHubImages.circlesIcon} alt="" className="filter invert-50" />
                            </span>
                            <span className="text-ink">Reading Goals</span>
                        </div>
                        <div>
                            <img
                                src={ReadHubImages.ForwardArrow}
                                alt=""
                                className="filter invert-75"
                            />
                        </div>
                    </div>
                    {/* The only route to the plans from here: without it there
                        is no entry point to billing except hitting a 402, which
                        somebody who has not yet met a limit never does. */}
                    <div
                        className="card bg-surface flex flex-row justify-between w-full items-center p-5"
                        onClick={() => navigate('/plans')}
                    >
                        <div className="flex flex-row gap-2 items-center justify-start">
                            <span>
                                <img src={ReadHubImages.crown} alt="" className="h-6 w-6" />
                            </span>
                            <span className="text-ink">Plans</span>
                        </div>
                        <div>
                            <img
                                src={ReadHubImages.ForwardArrow}
                                alt=""
                                className="filter invert-75"
                            />
                        </div>
                    </div>
                    <div
                        className="card bg-surface flex flex-row justify-between w-full items-center p-5"
                        onClick={() => navigate('/profile/statistics')}
                    >
                        <div className="flex flex-row gap-2 items-center justify-start">
                            <span>
                                <img src={ReadHubImages.statisticsIcon} alt="" />
                            </span>
                            <span className="text-ink">Statistics</span>
                        </div>
                        <div>
                            <img
                                src={ReadHubImages.ForwardArrow}
                                alt=""
                                className="filter invert-75"
                            />
                        </div>
                    </div>
                    {/*
                        The way back into the author space.

                        It was reachable exactly once: signing up as an author
                        sends you to sign in with `next=/author/setup`, and
                        nothing anywhere linked to it afterwards. Abandon the
                        form, sign out, or come back tomorrow and the whole
                        publishing side of the product was gone -- with an
                        account that still said you were an author.

                        On the profile rather than in the navigation because
                        most readers never publish, and a tab that means
                        nothing to most people is how a navigation stops being
                        read at all.
                    */}
                    <div
                        className="card bg-surface flex flex-row justify-between w-full items-center p-5"
                        onClick={() => navigate('/author/setup')}
                    >
                        <div className="flex flex-row gap-2 items-center justify-start">
                            <span>
                                <img src={ReadHubImages.bookAchievementIcon} alt="" />
                            </span>
                            <span className="text-ink">Publishing</span>
                        </div>
                        <div>
                            <img
                                src={ReadHubImages.ForwardArrow}
                                alt=""
                                className="filter invert-75"
                            />
                        </div>
                    </div>
                    {/*
                        Earnings, beside Publishing rather than buried inside
                        it.

                        The setup screen is a five-step wizard that opens on
                        whichever step the author has not finished, so a
                        verified author arrives at "add a book" -- and a link
                        to their money parked somewhere inside that flow is a
                        link most of them would never meet. This is the row
                        somebody comes looking for when the question is "what
                        have I made?", so it is a row.

                        Shown to everybody, like Publishing above it: the
                        wallet itself answers a reader with the reason they
                        have nothing to see and a way to the setup screen,
                        which is a better answer than a row that is not there.
                    */}
                    <div
                        className="card bg-surface flex flex-row justify-between w-full items-center p-5"
                        onClick={() => navigate('/author/wallet')}
                    >
                        <div className="flex flex-row gap-2 items-center justify-start">
                            <span>
                                <img src={ReadHubImages.pricingIcon} alt="" className="h-6 w-6" />
                            </span>
                            <span className="text-ink">Earnings</span>
                        </div>
                        <div>
                            <img
                                src={ReadHubImages.ForwardArrow}
                                alt=""
                                className="filter invert-75"
                            />
                        </div>
                    </div>
                    <div
                        className="card bg-surface flex rounded-b-xl flex-row justify-between w-full items-center p-5"
                        onClick={() => navigate('/profile/settings')}
                    >
                        <div className="flex flex-row gap-2 items-center justify-start">
                            <span>
                                <img src={ReadHubImages.settingsIcon} alt="" />
                            </span>
                            <span className="text-ink">Settings</span>
                        </div>
                        <div>
                            <img
                                src={ReadHubImages.ForwardArrow}
                                alt=""
                                className="filter invert-75"
                            />
                        </div>
                    </div>
                </div>

                <div
                    className="card mt-10 justify-center items-center mb-40 border border-line rounded-lg p-3 flex flex-row gap-3"
                    onClick={handleLogout}
                >
                    <span>
                        <img src={ReadHubImages.signoutIcon} alt="" />
                    </span>
                    <span className="text-danger">Sign Out</span>
                </div>
            </div>
        </>
    );
};

export default Profile;
