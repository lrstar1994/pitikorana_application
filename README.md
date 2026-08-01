# PITIK'ORANA ho an'ny FJKM FALIMANJAKA

Pilote bilingue Malagasy / Francais pour la collecte du Fetin'ny Taranaka.

## Demarrage

```bash
cp .env.example .env.local
npm install
npm run dev
```

Ouvrir `http://localhost:3000/connexion`. Le formulaire de connexion est un
acces de demonstration ; l'authentification Supabase doit etre raccordee avant
la collecte reelle.

## Verifications

```bash
npm run lint
npx tsc --noEmit
npm run build
npm test
```

## Supabase local et isolation du schema

Toutes les donnees applicatives sont explicitement creees dans le schema
`pitikorana`. Les migrations ne creent aucun objet applicatif dans `public` et
ne modifient ni `storage`, ni `extensions`, ni les autres schemas geres par
Supabase. `pitikorana_private` n'est pas cree : aucun objet exclusivement
serveur ne le justifie encore.

Le client Supabase et le repository ciblent explicitement `pitikorana`. Pour
utiliser la Data API, ce schema devra etre ajoute manuellement aux schemas
exposes du projet Supabase autorise. Il ne faut pas exposer un futur
`pitikorana_private`.

Le schema est verrouille par defaut :

- aucun acces `anon` ;
- RLS activee sur toutes les tables ;
- aucun acces aux lignes pour `authenticated` avant le futur patch Auth/RLS ;
- aucune politique generale `USING (true)` ;
- acces technique `service_role` reserve au serveur, jamais au navigateur.

Le fichier `supabase/seed.sql` contient uniquement des donnees fictives pour un
environnement local/test et n'ouvre aucun acces anonyme.

Avant toute application distante :

1. confirmer le projet Supabase partage cible ;
2. verifier que `pitikorana` n'existe pas deja avec un autre proprietaire ;
3. ajouter seulement `pitikorana` aux schemas exposes de la Data API ;
4. valider le futur patch Auth, roles, GRANT et politiques RLS ;
5. ne jamais executer `supabase db push` sans autorisation explicite.

Voir `outputs/AUDIT_SCHEMA_PITIKORANA.md` pour l'inventaire des objets et les
conditions de raccordement.

## Architecture

- `app/` : routes App Router et interface responsive.
- `src/i18n/` : points d'entree des traductions centralisees.
- `src/config/` : terminologie genealogique modifiable.
- `src/lib/` : services metier et repository Supabase.
- `supabase/migrations/` : schema local isole.
- `supabase/seed.sql` : donnees de demonstration identifiees comme telles.
- `tests/` : controles structurels et regles metier.
