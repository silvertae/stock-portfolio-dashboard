import { useAuth } from "../auth/AuthProvider";

export function AuthenticationGate() {
  const { error, signIn } = useAuth();

  return (
    <main className="authentication-gate">
      <section className="authentication-card" aria-labelledby="sign-in-title">
        <p className="eyebrow">PRIVATE PORTFOLIO</p>
        <h1 id="sign-in-title">로그인 후 포트폴리오를 확인하세요.</h1>
        <p>
          이 대시보드는 등록된 소유자만 시장 데이터와 개인 포트폴리오에 접근할
          수 있습니다.
        </p>
        {error !== null ? <p className="auth-error">{error}</p> : null}
        <button className="sign-in-button" onClick={signIn} type="button">
          Google로 로그인
        </button>
      </section>
    </main>
  );
}
