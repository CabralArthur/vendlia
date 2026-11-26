import Link from "next/link";
import { appTheme } from "./fonts";

export default function NotFound() {
  return (
    <div className={appTheme}>
      <main className="grid min-h-screen place-items-center p-6 text-center">
        <div>
          <div className="num text-6xl font-medium">404</div>
          <p className="muted mt-3">Página não encontrada.</p>
          <Link href="/" className="btn btn-primary mt-6">Voltar</Link>
        </div>
      </main>
    </div>
  );
}
