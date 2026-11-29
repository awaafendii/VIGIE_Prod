import { LogIn, UploadCloud, Link2 } from "lucide-react";
import { C } from "../theme.js";
import { Conteneur, BoutonApp, Reveal } from "../components/ui.jsx";

const PARCOURS = [
  [LogIn, "Connectez-vous à votre espace"],
  [UploadCloud, "Importez votre fichier de gestion"],
  [Link2, "Partagez votre profil avec vos financeurs"],
];

export default function AppelAction() {
  return (
    <section className="py-16 sm:py-24" style={{ background: C.canvas }}>
      <Conteneur>
        <Reveal>
          <div className="relative overflow-hidden rounded-3xl px-6 py-12 text-center sm:px-12 sm:py-16" style={{ background: C.ink }}>
            <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full opacity-30 blur-3xl" style={{ background: C.teal }} aria-hidden="true" />
            <h2 className="relative mx-auto max-w-2xl font-serif text-3xl font-semibold leading-tight text-white sm:text-4xl">Pilotez votre trésorerie, anticipez le risque.</h2>
            <p className="relative mx-auto mt-4 max-w-xl text-base leading-relaxed" style={{ color: C.inkMuted }}>De l'import de votre fichier au partage de votre profil avec vos financeurs : tout se passe dans votre espace sécurisé.</p>
            <ol className="relative mx-auto mt-8 flex max-w-2xl flex-col items-center justify-center gap-3 sm:flex-row sm:gap-6">
              {PARCOURS.map(([Ic, lbl], i) => (
                <li key={lbl} className="flex items-center gap-2 text-sm sm:whitespace-nowrap" style={{ color: "#C9D2DD" }}>
                  <span className="grid h-7 w-7 place-items-center rounded-full text-[11px] font-bold" style={{ background: C.ink2, color: "#5EEAD4" }}>{i + 1}</span>
                  <Ic size={15} style={{ color: "#5EEAD4" }} /> {lbl}
                </li>
              ))}
            </ol>
            <BoutonApp className="relative mt-10 !px-6 !py-3 text-base" />
            <p className="relative mx-auto mt-5 text-xs" style={{ color: "#6B7A8D" }}>Accès sur invitation — comptes gérés par l'administration VIGIE.</p>
          </div>
        </Reveal>
      </Conteneur>
    </section>
  );
}
