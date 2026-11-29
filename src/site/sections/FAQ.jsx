import { ChevronDown } from "lucide-react";
import { C } from "../theme.js";
import { Section, EnTete, Reveal } from "../components/ui.jsx";

const QUESTIONS = [
  ["Faut-il un logiciel comptable ?", "Non. Un fichier Excel (.xlsx, .xlsm) ou CSV de ventes et de dépenses suffit. La correspondance des colonnes s'adapte à votre format : vous n'avez rien à ressaisir."],
  ["Mon fichier couvre plusieurs mois, ou une feuille par mois : que fait VIGIE ?", "VIGIE répertorie tous les mois présents et calcule pour chacun la trésorerie, les six signaux et le score. Il repère le début de la dégradation, les signaux en cause et le mois où l'alerte précoce se déclenche. Feuilles ventes et dépenses, journal de caisse ou une feuille par mois : la structure est reconnue automatiquement."],
  ["Comment VIGIE date-t-il les alertes et les prévisions ?", "Tout est situé par rapport à la date du jour, lue en temps réel : depuis quand l'alerte est active, à quelle date la tension de trésorerie est prévue et dans combien de jours, quand les signaux doivent être revérifiés. VIGIE indique aussi si les données du fichier sont à jour (moins de 35 jours) ou anciennes ; dans ce cas, il estime la trésorerie d'aujourd'hui en prolongeant la tendance et invite à transmettre un fichier récent."],
  ["Quels moyens de paiement sont reconnus ?", "Virement, espèces, Orange Money, Wave et prélèvement. Les autres libellés sont regroupés sous « Autre » et restent comptabilisés."],
  ["À quoi sert le rapprochement ?", "À comparer votre comptabilité à vos relevés bancaires ou mobile money. Si votre fichier contient déjà un rapprochement, VIGIE l'affiche. Sinon, ajoutez un relevé pour repérer les encaissements jamais enregistrés et les écritures à vérifier."],
  ["Que voit exactement une institution ?", "Avec votre accord : votre score, son évolution, sa décomposition en six signaux et votre position de trésorerie. Sans accord : uniquement l'encours qu'elle vous a consenti."],
  ["Puis-je afficher les montants dans une autre devise ?", "Oui. Les données restent en FCFA, mais l'application peut les afficher en euro, dollar américain, livre sterling, franc suisse, dollar canadien ou yuan, ainsi qu'en franc guinéen, dalasi, ouguiya, escudo cap-verdien, naira, cedi, dirham, rand ou shilling kényan. Pratique pour alléger les gros chiffres. L'euro est à parité fixe (1 € = 655,957 FCFA) ; les autres taux sont indicatifs."],
  ["Comment mon institution peut-elle me prévenir ?", "Si vous partagez votre profil, votre institution peut vous envoyer une recommandation dès qu'un point de vigilance apparaît : ventes impayées, trésorerie qui s'amenuise, encaissements non enregistrés… Vous la retrouvez dans l'onglet Recommandations : cochez les actions faites, proposez un plan, demandez un rendez-vous ou apportez une précision."],
  ["VIGIE remplace-t-il le PAR ?", "Non, il le complète. Le PAR mesure les retards constatés ; l'alerte précoce de VIGIE signale les emprunteurs encore à jour dont la trésorerie se dégrade."],
  ["Comment obtient-on un accès à VIGIE ?", "L'accès est nominatif : les comptes et le rattachement à une organisation (PME ou institution) sont créés par l'administration VIGIE. Une fois connecté, vous importez votre propre fichier de gestion dans un espace sécurisé — vos données ne sont visibles que de vous, et d'un financeur uniquement si vous lui accordez le partage."],
];

export default function FAQ() {
  return (
    <Section id="faq">
      <div className="grid gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
        <EnTete surtitre="FAQ" titre="Questions fréquentes" texte="L'essentiel pour bien démarrer, côté PME comme côté institution." />
        <Reveal className="divide-y divide-[#E3E6E2] rounded-xl border border-[#E3E6E2] bg-white">
          {QUESTIONS.map(([q, r]) => (
            <details key={q} className="group px-5 py-1 sm:px-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-left text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
                {q}
                <ChevronDown size={18} className="shrink-0 transition-transform group-open:rotate-180" style={{ color: C.teal }} />
              </summary>
              <p className="pb-5 text-sm leading-relaxed" style={{ color: C.muted }}>{r}</p>
            </details>
          ))}
        </Reveal>
      </div>
    </Section>
  );
}
