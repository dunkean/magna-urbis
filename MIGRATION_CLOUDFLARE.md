# Magna Urbis sur Cloudflare

Le domaine reste enregistré et renouvelé chez Namecheap. Le dépôt et les builds restent sur GitHub. Cloudflare peut d’abord servir de **proxy devant GitHub Pages** pour fournir les en-têtes de l’iframe. La migration de l’hébergement est une étape séparée que l’on peut vérifier sur une URL d’essai avant de basculer le domaine.

## Comparer les quotas

| Service | Limites qui comptent ici |
| --- | --- |
| GitHub Pages | Seuil souple de 100 Go de trafic par mois, site publié de 1 Go maximum. |
| Cloudflare Pages ou Workers Static Assets | Fichiers statiques servis gratuitement. Taille maximale de 25 Mio par fichier. Les fichiers actuels incluent un WASM multithread de 27,3 Mo et des morceaux de modèle jusqu’à 40 Mo. |
| Cloudflare R2 Standard | Trafic sortant gratuit. 10 Go-mois de stockage, 1 million d’opérations d’écriture et 10 millions d’opérations de lecture par mois inclus. Un téléchargement qui passe par le code d’un Worker compte aussi dans le quota Worker, de 100 000 requêtes par jour sur l’offre gratuite. |

[Limites GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) · [Limites Cloudflare Pages](https://developers.cloudflare.com/pages/platform/limits/) · [Limites Workers](https://developers.cloudflare.com/workers/platform/limits/) · [Tarifs Workers](https://developers.cloudflare.com/workers/platform/pricing/) · [Tarifs R2](https://developers.cloudflare.com/r2/pricing/)

## 1. Activer le proxy sans déplacer l’hébergement

1. Dans Namecheap, relève les entrées de **Domain List → Manage → Advanced DNS**, y compris `@`, `www`, `v1`, les MX, les TXT et les entrées de vérification. Garde une copie des valeurs et des TTL. Note les éventuels services spécifiques à Namecheap, comme les redirections ou le transfert de courrier, pour les reconfigurer si nécessaire.
2. Dans Cloudflare, ajoute `magna-urbis.org` comme site. Compare la zone importée avec celle de Namecheap. Pour cette première étape, reprends les entrées GitHub Pages existantes en mode **DNS only**. Laisse les entrées de messagerie et de vérification en **DNS only**.
3. Si DNSSEC est actif, désactive-le chez Namecheap et vérifie que l’ancien enregistrement DS a disparu avant de changer de serveurs. Dans **Domain List → Manage → Domain → Nameservers → Custom DNS**, saisis les deux serveurs attribués par Cloudflare et valide. Attends que la zone soit indiquée **Active**, puis vérifie la résolution du domaine, de `www` et de `v1`. Réactive ensuite DNSSEC avec les valeurs fournies par Cloudflare si tu l’utilises.
4. Vérifie que le certificat GitHub Pages répond en HTTPS sur `magna-urbis.org`, puis mets l’entrée web du domaine principal en **Proxied** (nuage orange). Dans **SSL/TLS**, sélectionne **Full (strict)** pour vérifier aussi le certificat de GitHub Pages. Garde le domaine personnalisé et HTTPS activés dans GitHub Pages. Vérifie à nouveau les trois noms après le changement.
5. Dans **Rules → Transform Rules → Modify Response Header**, crée les deux règles suivantes avec l’action **Set static**. Elles s’appliquent aux réponses HTTPS de Magna Urbis.

| Expression | En-tête | Valeur |
| --- | --- | --- |
| `http.host eq "magna-urbis.org" and (http.request.uri.path eq "/embed.html" or (starts_with(http.request.uri.path, "/assets/") and ends_with(http.request.uri.path, ".js")))` | `Cross-Origin-Embedder-Policy` | `require-corp` |
| `http.host eq "magna-urbis.org" and http.request.uri.path eq "/embed.html"` | `Cross-Origin-Resource-Policy` | `cross-origin` |

Si le proxy pose problème, repasse les entrées web en **DNS only**. GitHub Pages reprend le trafic directement. Namecheap BasicDNS ne peut pas appliquer ces en-têtes. Si tu gardes ses DNS, tu peux pointer le domaine vers un proxy HTTPS que tu héberges toi-même, par exemple Caddy ou Nginx.

[Changer les serveurs DNS chez Namecheap](https://www.namecheap.com/support/knowledgebase/article.aspx/767/10/how-to-change-dns-for-a-domain/) · [Configurer le proxy Cloudflare](https://developers.cloudflare.com/dns/proxy-status/) · [Mode TLS Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/) · [Modifier les en-têtes de réponse](https://developers.cloudflare.com/rules/transform/response-header-modification/create-dashboard/)

## 2. Déployer l’hébergement Cloudflare depuis GitHub Actions

Utilise **Workers Static Assets et un bucket R2 privé**. Le Worker sert les gros fichiers sous les URL existantes de `magna-urbis.org`. Cette configuration conserve le chargement du WASM et des modèles sur la même origine, ainsi que les URL exactes `/embed.html` et `/v2.html`. La limite de 25 Mio s’applique aussi aux fichiers statiques de Workers. R2 prend en charge les fichiers qui la dépassent.

### Préparer Cloudflare et le dépôt

1. Active **R2 Object Storage** et crée le bucket Standard privé `magna-urbis-web`. Crée un jeton API Cloudflare limité au compte concerné, avec les droits de déploiement Workers et d’écriture R2. Dans GitHub **Settings → Secrets and variables → Actions**, ajoute `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID`. Crée un Worker d’essai nommé `magna-urbis` ou laisse Wrangler le créer au premier déploiement.
2. Crée un répertoire `cloudflare/` dans le dépôt. Épingle une version de Wrangler 4 dans un `package.json` et son lockfile avec `npm install --save-dev --save-exact wrangler@4`. Renseigne le fichier `cloudflare/wrangler.toml` suivant. Garde le domaine public dans GitHub Pages pendant les essais.

```toml
name = "magna-urbis"
main = "worker.mjs"
compatibility_date = "2026-12-07"
workers_dev = true

[assets]
directory = "./site"
binding = "ASSETS"
html_handling = "none"
run_worker_first = ["/", "/index.html", "/v2", "/v2.html", "/embed.html", "/assets/*.js", "/next/*", "/test/*"]

[[r2_buckets]]
binding = "LARGE_ASSETS"
bucket_name = "magna-urbis-web"
```

Le Worker intercepte les pages à isoler et les chemins que le serveur statique ne connaît pas. Les assets ordinaires passent par le serveur statique. L’action génère `large-assets.json`, qui associe les chemins publics aux clés R2 immuables. Dans `cloudflare/worker.mjs`, utilise ce point de départ.

```js
import largeAssets from './large-assets.json';

export default {
  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const url = new URL(request.url);
    const path = url.pathname;
    const key = largeAssets[path];
    if (typeof key === 'string') {
      const object = request.method === 'HEAD'
        ? await env.LARGE_ASSETS.head(key)
        : await env.LARGE_ASSETS.get(key);
      if (!object) return new Response('File unavailable', { status: 503 });
      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set('Content-Length', String(object.size));
      headers.set('ETag', object.httpEtag);
      headers.set('Cache-Control', 'no-cache');
      return new Response('body' in object ? object.body : null, { headers });
    }

    if (['/v2', '/next', '/test'].includes(path)) {
      url.pathname += '/';
      return Response.redirect(url, 308);
    }
    if (path.endsWith('/')) url.pathname += 'index.html';
    const response = await env.ASSETS.fetch(new Request(url, request));
    const embed = /^(?:\/(?:next|test))?\/embed\.html$/.test(path);
    const studio = /^(?:\/(?:next|test))?\/(?:index\.html|v2\.html)$/.test(url.pathname);
    const workerAsset = /^(?:\/(?:next|test))?\/assets\/.*\.js$/.test(path);
    if (!response.ok || (!embed && !studio && !workerAsset)) return response;
    const headers = new Headers(response.headers);
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    if (embed) headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
    if (studio) headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    return new Response(response.body, { status: response.status, headers });
  },
};
```

### Construire et publier avec Actions

1. Pour la migration, garde la fabrication actuelle du site. `node web/scripts/deploy_site.mjs v2` dépose sur `gh-pages` le build testé, les deux moteurs WASM, le modèle, `version.json` et les dossiers déjà publiés. Le workflow Cloudflare démarre à chaque mise à jour de `gh-pages`, ou à la demande. Il récupère le commit exact de cette branche pour publier le même contenu sur Cloudflare.
2. Enregistre le workflow ci-dessous dans `.github/workflows/cloudflare-web.yml` sur `main`. Pour **workflow_dispatch**, il est disponible depuis `main`. Pour le déclenchement automatique, GitHub charge le workflow depuis la branche qui reçoit le push. Le script de publication doit donc copier ce fichier dans `gh-pages/.github/workflows/` après avoir assemblé le site et avant de lancer `git add`. Utilise pour cette publication une identité GitHub qui peut modifier un fichier de workflow et déclencher Actions. Un push fait avec `GITHUB_TOKEN` ne redéclenche pas un second workflow. Dans ce cas, utilise `workflow_dispatch` ou appelle le déploiement Cloudflare dans le même workflow.

```yaml
name: Publish V2 to Cloudflare
on:
  workflow_dispatch:
  push:
    branches: [gh-pages]
permissions:
  contents: read
concurrency:
  group: cloudflare-web
  cancel-in-progress: false
jobs:
  publish:
    runs-on: ubuntu-latest
    env:
      CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
      CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
    steps:
      - uses: actions/checkout@v4
        with:
          ref: main
          persist-credentials: false
      - uses: actions/checkout@v4
        with:
          ref: ${{ github.event_name == 'push' && github.sha || 'gh-pages' }}
          path: cloudflare/site
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - working-directory: cloudflare
        run: npm ci
      - working-directory: cloudflare
        run: |
          test -f site/embed.html
          test -f site/version.json
          test -f site/neural/models/manifest.json
          rm -rf site/.git site/.github
          rm -f site/CNAME site/.nojekyll
          python3 - <<'PY'
          import hashlib
          import json
          from pathlib import Path
          import subprocess
          from urllib.parse import quote

          files = {}
          site = Path("site")
          for file in sorted(site.rglob("*")):
              if not file.is_file() or file.stat().st_size <= 25 * 1024**2:
                  continue
              name = file.relative_to(site).as_posix()
              content_type = "application/wasm" if file.suffix == ".wasm" else "application/octet-stream"
              with file.open("rb") as stream:
                  digest = hashlib.file_digest(stream, "sha256").hexdigest()
              key = f"{digest}/{name}"
              subprocess.run(
                  ["npx", "--no-install", "wrangler", "r2", "object", "put",
                   f"magna-urbis-web/{key}", "--remote", "--file", str(file),
                   "--content-type", content_type],
                  check=True,
              )
              files["/" + quote(name, safe="/")] = key
              file.unlink()
          Path("large-assets.json").write_text(json.dumps(files))
          PY
          npx --no-install wrangler deploy
```

Ce déroulé réutilise le build existant et ses contrôles. Lorsque GitHub Pages ne sert plus d’origine, `gh-pages` peut rester la branche de distribution des artefacts. Pour construire entièrement sur un runner hébergé, il faut lui fournir la toolchain Rust épinglée, les paquets WASM mono et multithread, le runtime neuronal préparé et les poids vérifiés. Les dépendances et la procédure actuelle sont décrites dans le guide de publication du dépôt.

[Configuration des assets Workers](https://developers.cloudflare.com/workers/static-assets/binding/) · [Gestion des URL HTML](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/) · [R2 depuis un Worker](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/) · [Déclenchement des workflows GitHub](https://docs.github.com/en/actions/how-tos/writing-workflows/choosing-when-your-workflow-runs/triggering-a-workflow) · [Publication Magna Urbis](docs/WEB_PUBLICATION_FR.md)

## 3. Vérifier, basculer et revenir en arrière si besoin

1. Exécute **Publish V2 to Cloudflare → Run workflow**. Sur l’URL `workers.dev`, vérifie `/version.json`, `/v2.html`, `/embed.html?preview=1`, les URL déjà publiées et le téléchargement d’un modèle. Compare le SHA-256 du gros WASM et d’au moins un morceau R2 avec les fichiers de `gh-pages`. Vérifie l’en-tête `Cross-Origin-Embedder-Policy: require-corp` sur les scripts des workers avant la bascule.
2. Quand les tests sont verts, dans **Workers & Pages → magna-urbis → Settings → Domains & Routes**, bascule `magna-urbis.org` sur le Worker comme **Custom Domain**. Cloudflare crée l’entrée de routage et le certificat. Conserve une copie des entrées DNS GitHub Pages et retire les entrées du domaine principal qui entrent en conflit avec le domaine personnalisé. Assure la redirection de `www` vers le domaine principal, avec chemin et paramètres, et garde l’entrée `v1` pointée vers son hébergement actuel.
3. Rejoue l’iframe sur FMG local et contrôle les en-têtes du domaine public. FMG ordinaire doit rester utilisable en monothread. Pour vérifier le multithread, lance FMG sur une origine de test avec `Cross-Origin-Opener-Policy: same-origin` et `Cross-Origin-Embedder-Policy: require-corp`, puis ouvre un bourg. Dans le contexte de l’iframe, vérifie `crossOriginIsolated === true` et `data-wasm-mode="threads"`. L’adaptateur FMG fournit déjà `allow="cross-origin-isolated"`. La délégation doit également être autorisée par toute `Permissions-Policy` définie par l’hôte.
4. Pour revenir à un déploiement Cloudflare qui fonctionnait, utilise **Deployments → Rollback** et garde les objets R2 référencés par les versions conservées. Pour revenir à GitHub Pages, retire le domaine personnalisé du Worker et rétablis ses anciennes entrées DNS. Attends la validation HTTPS publique avant de retirer l’une des configurations.

```powershell
Resolve-DnsName magna-urbis.org -Type NS
curl.exe -fsSI 'https://magna-urbis.org/embed.html'
curl.exe -fsSI 'https://magna-urbis.org/v2.html'
curl.exe -fsS 'https://magna-urbis.org/version.json'
```

[Domaines personnalisés Workers](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [Isolation cross-origin des iframes](https://web.dev/articles/coop-coep#isolation_in_iframes) · [Validation de l’intégration Azgaar](docs/AZGAAR_EMBED_FR.md)
