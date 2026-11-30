/**
 * Affiche le contenu de la queue "messages-queue" et de la table "messages"
 * dans l'émulateur Azurite. Outil de vérification uniquement (hors application).
 *
 * Usage : npm run show:data   (Azurite doit être démarré)
 */
const { QueueClient } = require('@azure/storage-queue');
const { TableClient } = require('@azure/data-tables');

const CONNECTION = 'UseDevelopmentStorage=true';
const QUEUE_NAME = 'messages-queue';
const TABLE_NAME = 'messages';

function decode(text) {
    // Le binding Queue encode les messages en base64
    try {
        const decoded = Buffer.from(text, 'base64').toString('utf8');
        JSON.parse(decoded);
        return decoded;
    } catch {
        return text;
    }
}

async function showQueue() {
    const queue = new QueueClient(CONNECTION, QUEUE_NAME);
    if (!(await queue.exists())) {
        console.log(`Queue "${QUEUE_NAME}" : n'existe pas encore.`);
        return;
    }
    const { approximateMessagesCount } = await queue.getProperties();
    console.log(`Queue "${QUEUE_NAME}" : ${approximateMessagesCount} message(s) en attente`);
    const { peekedMessageItems } = await queue.peekMessages({ numberOfMessages: 32 });
    for (const m of peekedMessageItems) console.log('  -', decode(m.messageText));
}

async function showTable() {
    const table = TableClient.fromConnectionString(CONNECTION, TABLE_NAME, { allowInsecureConnection: true });
    const rows = [];
    try {
        for await (const e of table.listEntities()) {
            rows.push({
                RowKey: e.rowKey,
                receivedAt: e.receivedAt,
                processedAt: e.processedAt,
                payload: e.payload,
            });
        }
    } catch (err) {
        if (err.statusCode === 404) {
            console.log(`Table "${TABLE_NAME}" : n'existe pas encore.`);
            return;
        }
        throw err;
    }
    console.log(`Table "${TABLE_NAME}" : ${rows.length} entité(s)`);
    if (rows.length) console.table(rows);
}

(async () => {
    await showQueue();
    console.log();
    await showTable();
})().catch((err) => {
    console.error('Erreur :', err.message);
    console.error('Azurite est-il bien démarré ? (npm run azurite)');
    process.exit(1);
});
