import { app, HttpRequest, HttpResponseInit, InvocationContext, output } from '@azure/functions';

/**
 * Étape 1 – HTTP Trigger -> Queue Storage
 *
 * Reçoit une requête HTTP POST (body JSON), extrait les données
 * et les publie dans la queue "messages-queue".
 *
 * - Stateless : aucune donnée conservée entre deux appels.
 * - Pas de logique métier : on valide juste que le body est un objet JSON.
 * - Communication sortante uniquement via la queue (output binding).
 */

export const QUEUE_NAME = 'messages-queue';

// Output binding : le runtime écrit le message dans la queue pour nous.
// "AzureWebJobsStorage" -> UseDevelopmentStorage=true en local (Azurite).
const queueOutput = output.storageQueue({
    queueName: QUEUE_NAME,
    connection: 'AzureWebJobsStorage',
});

export async function httpIngest(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    // 1. Extraire les données reçues
    const raw = await request.text();
    let data: unknown;
    try {
        data = JSON.parse(raw);
    } catch {
        return { status: 400, jsonBody: { error: 'Le body doit être un JSON valide.' } };
    }
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        return { status: 400, jsonBody: { error: 'Le body doit être un objet JSON.' } };
    }

    // 2. Construire le message (données + métadonnées techniques)
    const message = {
        id: context.invocationId,
        receivedAt: new Date().toISOString(),
        data,
    };

    // 3. Publier dans la queue
    context.extraOutputs.set(queueOutput, message);
    context.log(`Message ${message.id} publié dans la queue "${QUEUE_NAME}".`);

    // 202 Accepted : la demande est acceptée, le traitement se fera plus tard (asynchrone)
    return { status: 202, jsonBody: { status: 'queued', id: message.id } };
}

app.http('httpIngest', {
    methods: ['POST'],
    authLevel: 'anonymous',
    extraOutputs: [queueOutput],
    handler: httpIngest,
});
