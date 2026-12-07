import React from "react";
import { FiChevronDown, FiFolder, FiGlobe, FiLock, FiTrash2 } from "react-icons/fi";
import { useFiles } from "../Context/FileContext";

const ContCard = ({
  fileName,
  page,
  totalPage,
  progress,
  onOpen,
  progPercent,
  continueRead,
  className,
  dense = false,
  file,
  coverImage,
  onDelete,
  showDelete = false,
  isPublic = false,
  onToggleShare,
  isSharing = false,
  category,
  categories = [],
  onCategoryChange,
}) => {
  const validProgress = Math.min(100, Math.max(0, progress));

  /*
    The caller's spacing wins, rather than being layered on top of the card's
    own.

    This used to append whatever was passed to a hardcoded `mb-8`, which left
    two margin utilities of equal specificity fighting over sheet order -- and
    appended the string "undefined" as a class for the one caller that passes
    nothing. In a grid the gap does the spacing, so the dashboard needs this
    margin gone, not overruled.
  */
  return (
    <div
      className={`bg-surface p-4 rounded-[10px] ${className ?? "mb-8"}`}
    >
      {/*
        `dense` is the dashboard's version of this card.

        Two of these sit side by side there, under a row of tiles and above a
        shelf of suggestions, so a 110px cover makes the section taller than
        everything around it put together. The Library shows one per row with
        nothing competing for the height, and keeps the larger cover.
      */}
      <div className={`flex ${dense ? "gap-3 mb-3" : "gap-4 mb-4"}`}>
        <div
          className={`shrink-0 overflow-hidden rounded-[10px] bg-primary ${
            dense
              ? "h-[84px] w-[60px]"
              : "h-[136px] w-[110px] max-xsm:w-[100px] max-xsm:h-[120px]"
          }`}
        >
          <img
            src={coverImage || `/note_stack.svg`}
            alt="books"
            className="w-full h-full object-cover"
          />
        </div>

        {/*
          The details take whatever width is left.

          This column was pinned to 210px, so on a wide browser the card grew
          and the text did not -- which is why a long title arrived truncated
          in the middle of an otherwise empty card. `min-w-0` is what lets it
          shrink on a narrow screen instead of pushing the cover off the edge.
        */}
        <div
          className={`flex min-w-0 flex-1 flex-col justify-between ${dense ? "gap-1.5" : "gap-3"}`}
        >
          {/*
            The title and this book's actions share a row.

            Both icons used to be positioned absolutely over this column, which
            printed them on top of the title -- the lock landed in the middle of
            a word. In a row the title simply ends where the buttons begin.
          */}
          <div className="flex items-start gap-2">
            <p
              className={`min-w-0 flex-1 text-ink font-semibold leading-snug line-clamp-2 ${
                dense ? "text-label_Large" : "text-tittle_Medium"
              }`}
            >
              {fileName}
            </p>

            <div className="flex shrink-0 items-center gap-1">
              {onToggleShare && (
                <button
                  type="button"
                  onClick={onToggleShare}
                  disabled={isSharing}
                  aria-pressed={isPublic}
                  aria-label={
                    isPublic
                      ? `Stop sharing ${fileName}`
                      : `Share ${fileName} with other readers`
                  }
                  title={
                    isPublic ? "Shared in Explore" : "Share with other readers"
                  }
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-surface-variant disabled:opacity-50 ${
                    isPublic ? "text-primary" : "text-[var(--ink-faint)]"
                  }`}
                >
                  {isPublic ? <FiGlobe size={17} /> : <FiLock size={17} />}
                </button>
              )}

              {showDelete && (
                <button
                  type="button"
                  onClick={onDelete}
                  aria-label={`Remove ${fileName}`}
                  title="Remove from your library"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/10"
                >
                  <FiTrash2 size={17} />
                </button>
              )}
            </div>
          </div>

          <div>
            <span className="flex text-tittle_Small text-[var(--ink-soft)] justify-between mb-2 font-medium">
              <p>Progress</p>
              <p>{progPercent}</p>
            </span>
            <span className="flex h-[7px] bg-[var(--border)] rounded-[12px] relative">
              <span
                className="h-[7px] bg-primary rounded-full transition-all duration-300 ease-out"
                style={{ width: `${validProgress}%` }}
              ></span>
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <p className="text-[var(--ink-soft)] max-xsm:text-[15px]">
              {`page ${page} of ${totalPage}`}
            </p>

            {/*
              The category, as a pill that is also the control.

              It was a bare folder icon with a transparent <select> laid over
              it: nothing said it could be opened, and nothing said which
              category the book was already in -- the one thing a reader looks
              at a category control to find out. The native select is kept
              underneath, so a phone still gets its own picker and the keyboard
              still works.
            */}
            {onCategoryChange && (
              <label
                className="relative flex max-w-[55%] shrink-0 items-center gap-1 rounded-full border border-line px-2.5 py-1 text-label_Small text-[var(--ink-soft)] transition-colors hover:border-line-strong hover:text-ink"
                title="Set book category"
              >
                <FiFolder size={12} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{category || "Uncategorized"}</span>
                <FiChevronDown size={12} className="shrink-0" aria-hidden="true" />
                <select
                  aria-label={`Set category for ${fileName}`}
                  value={category || ""}
                  onChange={(event) => onCategoryChange(event.target.value)}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  <option value="">Uncategorized</option>
                  {categories.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
      </div>
      <div>
        {/*
          `bg-primary/56` with `text-primary` put the brand blue on 56% of
          itself, which is the label and the button in nearly the same colour --
          legible in the mock and not much else. The wash is the same pairing
          the shortcuts on Explore use.
        */}
        <button
          onClick={onOpen}
          className={`w-full rounded-[11px] bg-brand-wash text-primary font-semibold flex justify-center items-center gap-1 transition-colors hover:bg-primary/15 active:bg-primary/20 ${
            dense ? "h-[40px] text-label_Large" : "h-[46px]"
          }`}
        >
          <img src="/play_arrow.svg" alt="" className="w-[24px]" />
          {continueRead}
        </button>
      </div>
    </div>
  );
};

export default ContCard;
