import { app, InvocationContext, output } from '@azure/functions';

/**
 * Étape 2 – Queue Trigger -> Table Storage
 *
 * Déclenchée automatiquement à l'arrivée d'un message dans "messages-queue",
 * elle lit le message et l'écrit dans la table "messages".
 *
 * - Indépendante de la fonction HTTP : aucun import, aucun appel direct.
 *   Le seul lien entre les deux est le nom de la queue.
 * - Uniquement des bindings : trigger Queue en entrée, Table en sortie.
 *   Aucun SDK de stockage dans le code.
 */

const QUEUE_NAME = 'messages-queue';
const TABLE_NAME = 'messages';

// Output binding : le runtime insère l'entité dans la table pour nous.
const tableOutput = output.table({
    tableName: TABLE_NAME,
    connection: 'AzureWebJobsStorage',
});

interface QueueMessage {
    id: string;
    receivedAt: string;
    data: Record<string, unknown>;
}

export async function queueToTable(queueItem: unknown, context: InvocationContext): Promise<void> {
    // 1. Lire le contenu du message (le runtime le désérialise déjà s'il est en JSON)
    const message = (typeof queueItem === 'string' ? JSON.parse(queueItem) : queueItem) as QueueMessage;

    context.log(
        `Message ${message.id} reçu (tentative n°${context.triggerMetadata.dequeueCount}).`
    );

    // 2. Construire l'entité Table Storage.
    //    PartitionKey + RowKey sont obligatoires et forment la clé unique.
    //    Une entité Table n'accepte que des valeurs simples : l'objet "data" est stocké en JSON.
    const entity = {
        PartitionKey: 'message',
        RowKey: message.id,
        receivedAt: message.receivedAt,
        processedAt: new Date().toISOString(),
        payload: JSON.stringify(message.data),
    };

    // 3. Écrire dans la table
    context.extraOutputs.set(tableOutput, entity);
    context.log(`Message ${message.id} écrit dans la table "${TABLE_NAME}".`);
}

app.storageQueue('queueToTable', {
    queueName: QUEUE_NAME,
    connection: 'AzureWebJobsStorage',
    extraOutputs: [tableOutput],
    handler: queueToTable,
});
