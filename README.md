# archi-serverless — HTTP → Queue → Table avec Azure Functions

Application serverless **Azure Functions** (TypeScript, modèle de programmation Node.js v4) qui reçoit des données par HTTP, les fait transiter par une **Queue Storage**, puis les enregistre dans une **Table Storage**.

Tout s'exécute **en local**. Les services de stockage Azure sont émulés par **Azurite**, donc aucun compte Azure n'est nécessaire.

---

## Architecture

```
                 ┌──────────────────┐   output    ┌─────────────────┐   trigger   ┌──────────────────┐   output    ┌──────────────────┐
  Client ──POST─▶│   httpIngest     │──binding───▶│ Queue Storage   │────────────▶│  queueToTable    │──binding───▶│ Table Storage    │
  (JSON)  ◀─202──│  (HTTP trigger)  │             │ messages-queue  │             │ (Queue trigger)  │             │ messages         │
                 └──────────────────┘             └─────────────────┘             └──────────────────┘             └──────────────────┘
```

**Principes appliqués**

- **Découplage par la queue.** Les deux fonctions ne se connaissent pas : aucun import, aucun appel direct. Leur seul point commun est le nom de la queue `messages-queue`. La fonction HTTP dépose un message, et c'est le runtime Azure Functions qui déclenche la seconde fonction.
- **Traitement asynchrone.** La fonction HTTP répond `202 Accepted` tout de suite, sans attendre l'écriture en table. Si `queueToTable` est arrêtée ou lente, les messages restent dans la queue et sont traités plus tard, sans perte.
- **Fonctions stateless.** Aucune donnée n'est conservée en mémoire entre deux exécutions : tout l'état est dans le stockage.
- **Bindings Azure uniquement.** Le code n'utilise aucun SDK de stockage : les triggers et bindings déclarés gèrent la lecture et l'écriture dans la queue et dans la table.
- **Résilience native.** En cas d'échec, un message de la queue est retenté automatiquement (5 fois par défaut). Après ces 5 échecs, il est déplacé dans la queue d'erreurs `messages-queue-poison`.

---

## Rôle de chaque fonction

### 1. `httpIngest` — HTTP trigger → Queue Storage

Fichier : [`src/functions/httpIngest.ts`](src/functions/httpIngest.ts)

| | |
|---|---|
| Déclencheur | HTTP `POST /api/httpIngest` (anonyme) |
| Entrée | Body JSON (un objet) |
| Sortie | Output binding `storageQueue` vers la queue `messages-queue` |
| Réponse | `202 Accepted` + id du message, ou `400` si le body n'est pas un objet JSON |

Rôle : recevoir la requête, extraire les données du body et publier dans la queue un message de la forme :

```json
{ "id": "<invocationId>", "receivedAt": "<date ISO>", "data": { ...body reçu... } }
```

Aucune logique métier : la fonction vérifie seulement que le body est un objet JSON valide.

### 2. `queueToTable` — Queue trigger → Table Storage

Fichier : [`src/functions/queueToTable.ts`](src/functions/queueToTable.ts)

| | |
|---|---|
| Déclencheur | Queue Storage `messages-queue` (à l'arrivée d'un message) |
| Sortie | Output binding `table` vers la table `messages` |

Rôle : lire le contenu du message et l'écrire dans la table sous forme d'entité :

| Propriété | Valeur |
|---|---|
| `PartitionKey` | `"message"` |
| `RowKey` | id du message (le même que celui renvoyé par l'appel HTTP) |
| `receivedAt` | date de réception de la requête HTTP |
| `processedAt` | date d'écriture en table |
| `payload` | données reçues, sérialisées en JSON (une entité Table n'accepte que des valeurs simples) |

---

## Structure du projet

```
TP1-archi-serverless/
├── src/functions/
│   ├── httpIngest.ts            # Fonction 1 : HTTP -> Queue
│   └── queueToTable.ts          # Fonction 2 : Queue -> Table
├── scripts/
│   └── show-data.js             # Outil de vérification : affiche la queue et la table
├── host.json                    # Configuration du runtime Functions (extension bundle)
├── local.settings.example.json  # Modèle de configuration locale (à copier)
├── package.json                 # Dépendances et scripts npm
└── tsconfig.json                # Configuration TypeScript
```

`local.settings.json` n'est pas versionné, comme le veut la convention Azure Functions, car ce fichier peut contenir des secrets. Il se crée à partir de `local.settings.example.json`. En local, il ne contient que la chaîne de connexion de l'émulateur :

```json
"AzureWebJobsStorage": "UseDevelopmentStorage=true"
```

---

## Lancer le projet en local

### Prérequis

| Outil | Version | Installation |
|---|---|---|
| Node.js | 18, 20 ou 22 | https://nodejs.org |
| Azure Functions Core Tools | v4 | `winget install Microsoft.Azure.FunctionsCoreTools` (Windows) — voir la [doc officielle](https://learn.microsoft.com/azure/azure-functions/functions-run-local) pour macOS/Linux |

Azurite est inclus dans les dépendances de développement : pas besoin de l'installer séparément.

### 1. Installer et configurer

```bash
git clone https://github.com/Salome-B/TP1-archi-serverless.git
cd TP1-archi-serverless
npm install
cp local.settings.example.json local.settings.json      # PowerShell : Copy-Item local.settings.example.json local.settings.json
```

### 2. Démarrer Azurite (terminal 1)

```bash
npm run azurite
```

Les services Blob, Queue et Table écoutent alors sur `127.0.0.1`, ports `10000`, `10001` et `10002`. Les données de l'émulateur sont stockées dans `.azurite/`.

> Autre possibilité : utiliser l'extension VS Code **Azurite** (`Ctrl+Shift+P` → *Azurite: Start*). Une seule instance peut tourner à la fois, sinon une erreur `EADDRINUSE` apparaît.

### 3. Démarrer les fonctions (terminal 2)

```bash
npm start
```

Cette commande compile le TypeScript puis lance `func start`. Le runtime affiche les deux fonctions :

```
Functions:
        httpIngest: [POST] http://localhost:7071/api/httpIngest
        queueToTable: queueTrigger
```

### 4. Tester l'enchaînement HTTP → Queue → Table (terminal 3)

**Envoyer une requête :**

```bash
curl -X POST http://localhost:7071/api/httpIngest \
     -H "Content-Type: application/json" \
     -d '{"orderId": 42, "product": "clavier", "quantity": 2}'
```

PowerShell :

```powershell
Invoke-RestMethod http://localhost:7071/api/httpIngest -Method POST -ContentType 'application/json' -Body '{"orderId": 42, "product": "clavier", "quantity": 2}'
```

Réponse attendue :

```json
{ "status": "queued", "id": "e8417d9e-5c3e-4a2a-b2c7-1f64dd6c59cd" }
```

**Vérifier les logs** (terminal 2). On voit le même id traverser les deux fonctions :

```
Executing 'Functions.httpIngest' ...
Message e8417d9e-… publié dans la queue "messages-queue".
Executed 'Functions.httpIngest' (Succeeded, ...)
Executing 'Functions.queueToTable' (Reason='New queue message detected on 'messages-queue'.', ...)
Message e8417d9e-… reçu (tentative n°1).
Message e8417d9e-… écrit dans la table "messages".
Executed 'Functions.queueToTable' (Succeeded, ...)
```

**Vérifier le contenu de la queue et de la table :**

```bash
npm run show:data
```

```
Queue "messages-queue" : 0 message(s) en attente

Table "messages" : 1 entité(s)
┌─────────┬────────────────────────────────────────┬──────────────────────────┬──────────────────────────┬─────────────────────────────────────────────────┐
│ (index) │ RowKey                                 │ receivedAt               │ processedAt              │ payload                                         │
├─────────┼────────────────────────────────────────┼──────────────────────────┼──────────────────────────┼─────────────────────────────────────────────────┤
│ 0       │ 'e8417d9e-5c3e-4a2a-b2c7-1f64dd6c59cd' │ '2026-11-30T10:21:35...' │ '2026-11-30T10:21:37...' │ '{"orderId":42,"product":"clavier","quantity":2}' │
└─────────┴────────────────────────────────────────┴──────────────────────────┴──────────────────────────┴─────────────────────────────────────────────────┘
```

Une interface graphique est aussi disponible : dans **Azure Storage Explorer**, ouvrir *Emulator & Attached → Storage Accounts → (Emulator - Default Ports)*, puis *Queues → `messages-queue`* et *Tables → `messages`*.

### Observer le découplage (optionnel)

Lancer uniquement la fonction HTTP :

```bash
npm run build
func start --functions httpIngest
```

Envoyer une requête, puis lancer `npm run show:data` : le message est **en attente dans la queue** et la table n'a pas changé. Arrêter le runtime puis lancer `npm start` : `queueToTable` traite immédiatement le message en attente, qui apparaît dans la table.

### Cas d'erreur

| Requête | Réponse |
|---|---|
| Body qui n'est pas du JSON (`pas du json`) | `400 {"error":"Le body doit être un JSON valide."}` |
| Body JSON qui n'est pas un objet (`[1,2,3]`) | `400 {"error":"Le body doit être un objet JSON."}` |

Dans ces deux cas, aucun message n'est publié dans la queue.

---

## Technologies

- Azure Functions v4 (runtime 4.x), modèle de programmation Node.js v4, TypeScript
- Azure Storage Queue et Table, émulés en local par Azurite
- Extension bundle `Microsoft.Azure.Functions.ExtensionBundle` `[4.*, 5.0.0)`, déclaré dans `host.json`
