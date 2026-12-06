import { useLocation, useNavigate } from "react-router-dom";
import { useModalStore } from "@/features/library/store/modalStore";

/** YouTube-Music-style bottom navigation for the phone PWA. */
export function MobileBottomNav() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const searchOpen = useModalStore((state) => state.searchOpen);
  const toggleSearch = useModalStore((state) => state.toggleSearch);
  const openSettings = useModalStore((state) => state.openSettings);

  const items = [
    {
      label: "Home",
      active: pathname === "/",
      onClick: () => navigate("/"),
      icon: <path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z" />,
    },
    {
      label: "Search",
      active: searchOpen,
      onClick: toggleSearch,
      icon: (
        <>
          <circle cx="11" cy="11" r="7" />
          <path d="m16.5 16.5 4 4" />
        </>
      ),
    },
    {
      label: "Library",
      active:
        pathname.startsWith("/library") || pathname.startsWith("/collection"),
      onClick: () => navigate("/library"),
      icon: (
        <>
          <path d="M4 5h7v14H4zM14 5h6v14h-6z" />
        </>
      ),
    },
    {
      label: "Settings",
      active: false,
      onClick: () => openSettings(),
      icon: (
        <>
          <circle cx="12" cy="12" r="3.2" />
          <path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1" />
        </>
      ),
    },
  ];

  return (
    <nav className="flex h-[58px] shrink-0 items-stretch justify-around border-t border-border-primary bg-bg-elevated/95 backdrop-blur-xl">
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          onClick={item.onClick}
          className={`flex flex-1 cursor-pointer flex-col items-center justify-center gap-[3px] border-0 bg-transparent ${
            item.active ? "text-text-primary" : "text-text-tertiary"
          }`}
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill={item.label === "Home" ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            {item.icon}
          </svg>
          <span className="text-[11px] font-[500] leading-none">
            {item.label}
          </span>
        </button>
      ))}
    </nav>
  );
}
