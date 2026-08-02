import { useState, type PropsWithChildren } from "react";

import { useAuth } from "../auth/AuthProvider";
import { SymbolSearch, type VerifiedSymbol } from "./SymbolSearch";

const navigation = [
  { href: "#overview", icon: "▦", label: "Dashboard" },
  { href: "#chart", icon: "⌁", label: "Chart" },
  { href: "#planner", icon: "◎", label: "Portfolio Planner" },
  { href: "#watchlist", icon: "▤", label: "Watchlist" },
] as const;

function initials(name: string | null, email: string | null): string {
  const source = name ?? email ?? "LP";

  return source
    .split(/\s|@/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.slice(0, 1).toUpperCase())
    .join("");
}

function AuthControl() {
  const { error, isFirebaseAvailable, signIn, signOut, status, user } =
    useAuth();

  if (!isFirebaseAvailable) {
    return (
      <>
        <span className="mock-pill">Local preview</span>
        <span className="profile-badge" aria-label="로컬 사용자">
          LP
        </span>
      </>
    );
  }

  if (status === "loading") {
    return <span className="auth-status">인증 확인 중</span>;
  }

  if (user === null) {
    return (
      <div className="auth-control">
        {error !== null ? <span className="auth-error">{error}</span> : null}
        <button className="sign-in-button" onClick={signIn} type="button">
          Google로 로그인
        </button>
      </div>
    );
  }

  return (
    <div className="auth-control">
      <span className="auth-user" title={user.uid}>
        {user.displayName ?? user.email ?? "Portfolio owner"}
      </span>
      <span className="profile-badge" aria-label="로그인한 사용자">
        {initials(user.displayName, user.email)}
      </span>
      <button className="sign-out-button" onClick={signOut} type="button">
        로그아웃
      </button>
    </div>
  );
}

type AppShellProps = PropsWithChildren<{
  onVerifiedSymbol(symbol: VerifiedSymbol): void;
}>;

export function AppShell({ children, onVerifiedSymbol }: AppShellProps) {
  const [isNavigationOpen, setIsNavigationOpen] = useState(false);

  const closeNavigation = () => setIsNavigationOpen(false);

  function handleSidebarVerifiedSymbol(symbol: VerifiedSymbol) {
    closeNavigation();
    onVerifiedSymbol(symbol);
  }

  return (
    <div className="dashboard-shell">
      <header className="topbar">
        <div className="topbar__brand-row">
          <button
            aria-controls="portfolio-navigation"
            aria-expanded={isNavigationOpen}
            aria-label="메뉴 열기"
            className="navigation-toggle"
            onClick={() => setIsNavigationOpen((value) => !value)}
            type="button"
          >
            ☰
          </button>
          <a aria-label="Stock Portfolio" className="brand" href="#overview">
            EquiTrade
          </a>
          <nav className="topbar__nav" aria-label="주 메뉴">
            <a className="is-active" href="#overview">
              Dashboard
            </a>
            <a href="#watchlist">Watchlist</a>
            <a href="#planner">Planner</a>
          </nav>
        </div>
        <div className="topbar__actions">
          <SymbolSearch onVerifiedSymbol={onVerifiedSymbol} />
          <AuthControl />
        </div>
      </header>

      <aside
        className={`sidebar${isNavigationOpen ? " is-open" : ""}`}
        id="portfolio-navigation"
      >
        <div className="sidebar__heading">
          <strong>Portfolio</strong>
          <span>PERSONAL WORKSPACE</span>
        </div>
        <div className="sidebar__search">
          <SymbolSearch onVerifiedSymbol={handleSidebarVerifiedSymbol} />
        </div>
        <nav className="sidebar__nav" aria-label="포트폴리오 메뉴">
          {navigation.map((item) => (
            <a
              className={item.href === "#overview" ? "is-active" : undefined}
              href={item.href}
              key={item.href}
              onClick={closeNavigation}
            >
              <span aria-hidden="true">{item.icon}</span>
              {item.label}
            </a>
          ))}
        </nav>
        <div className="sidebar__footer">
          <p>Portfolio workspace</p>
          <span>주문·입출금 기능은 제공하지 않습니다.</span>
        </div>
      </aside>
      {isNavigationOpen ? (
        <button
          aria-label="메뉴 닫기"
          className="navigation-scrim"
          onClick={closeNavigation}
          type="button"
        />
      ) : null}

      {children}
    </div>
  );
}
