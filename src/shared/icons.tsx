import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;
const make = (d: string, filled = false, sw = 1.8) =>
  function Icon(p: P) {
    return (
      <svg
        viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"
        fill={filled ? "currentColor" : "none"} stroke="currentColor"
        strokeWidth={filled ? 1 : sw} strokeLinecap="round" strokeLinejoin="round" {...p}
      >
        <path d={d} />
      </svg>
    );
  };

export const HomeIcon = make("M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10");
export const SearchIcon = make("M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5");
export const LibraryIcon = make("M4 4v16M9 4v16M14 5l5.5 15");
export const CompassIcon = make("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z");
export const HeartIcon = make("M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z");
export const PlayIcon = make("M7 4.5v15l13-7.5z", true);
export const PauseIcon = make("M6 4h4v16H6zM14 4h4v16h-4z", true);
export const NextIcon = make("M5 4.5v15l10-7.5zM17 4.5h2.5v15H17z", true);
export const PrevIcon = make("M19 4.5v15L9 12zM7 4.5H4.5v15H7z", true);
export const ShuffleIcon = make("M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5");
export const RepeatIcon = make("M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3");
export const CheckIcon = make("M20 6 9 17l-5-5", false, 2.4);
export const MoreIcon = make("M5 12h.01M12 12h.01M19 12h.01", false, 3);
export const ChevronDownIcon = make("M6 9l6 6 6-6");
export const ChevronUpIcon = make("M6 15l6-6 6 6");
export const ChevronLeftIcon = make("M15 6l-6 6 6 6");
export const ChevronRightIcon = make("M9 6l6 6-6 6");
export const FullscreenIcon = make("M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5");
export const ExitFullscreenIcon = make("M4 9h5V4M15 4v5h5M20 15h-5v5M9 20v-5H4");
export const PlusIcon = make("M12 5v14M5 12h14");
export const CloseIcon = make("M6 6l12 12M18 6 6 18");
export const VolumeIcon = make("M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 5.5a9 9 0 0 1 0 13");
export const VolumeLowIcon = make("M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7");
export const VolumeMuteIcon = make("M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6");
export const QueueIcon = make("M4 6h12M4 12h12M4 18h8M18 15v6l4-3z");
export const UserIcon = make("M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0");
export const ShareIcon = make("M12 3v12M7 8l5-5 5 5M5 14v6h14v-6");
export const UploadIcon = make("M12 16V4M7 9l5-5 5 5M4 20h16");
export const TrashIcon = make("M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13");
export const MusicIcon = make("M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z");
export const ClockIcon = make("M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z");
export const HeadphonesIcon = make("M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H4zM17 15h3v5h-3z");
