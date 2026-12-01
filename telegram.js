import { log } from 'console';

const TELEGRAM_API_BASE = 'https://api.telegram.org/bot';

/**
 * Module Bot Telegram léger (0 dépendance externe, utilise fetch natif Node.js)
 * Permet de lier des numéros WhatsApp via @Jellal_fer sans passer par le site web.
 */
export function startTelegramBot({
  token,
  sessions,
  startSession,
  deleteSession,
  logActivity,
}) {
  if (!token || !token.trim()) {
    logActivity('ℹ️ [Telegram] Aucun TELEGRAM_BOT_TOKEN configuré dans .env — Bot Telegram en veille.', 'warn');
    return null;
  }

  const cleanToken = token.trim();
  const allowedIdsRaw = process.env.TELEGRAM_ALLOWED_IDS || '';
  const allowedIds = new Set(
    allowedIdsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

  let offset = 0;
  let isRunning = true;

  async function tgRequest(method, body = null, isFormData = false) {
    const url = `${TELEGRAM_API_BASE}${cleanToken}/${method}`;
    const options = { method: 'POST' };
    if (body) {
      if (isFormData) {
        options.body = body;
      } else {
        options.headers = { 'Content-Type': 'application/json' };
        options.body = JSON.stringify(body);
      }
    }
    const res = await fetch(url, options);
    const data = await res.json();
    if (!data.ok) {
      throw new Error(data.description || `Erreur Telegram API (${method})`);
    }
    return data.result;
  }

  async function sendMessage(chatId, text, extra = {}) {
    try {
      return await tgRequest('sendMessage', {
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
        ...extra,
      });
    } catch (err) {
      // Fallback sans Markdown si le texte contient des caractères spéciaux non échappés
      return await tgRequest('sendMessage', {
        chat_id: chatId,
        text,
        ...extra,
      }).catch(() => null);
    }
  }

  async function sendPhotoBuffer(chatId, buffer, caption = '') {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('photo', new Blob([buffer], { type: 'image/png' }), 'qrcode.png');
    if (caption) {
      form.append('caption', caption);
      form.append('parse_mode', 'Markdown');
    }
    return await tgRequest('sendPhoto', form, true);
  }

  function isAuthorized(msg) {
    if (allowedIds.size === 0) return true;
    const userId = String(msg.from?.id || '');
    const chatId = String(msg.chat?.id || '');
    return allowedIds.has(userId) || allowedIds.has(chatId);
  }

  async function handleUpdate(update) {
    const msg = update.message;
    if (!msg || !msg.text) return;

    const chatId = msg.chat.id;
    const text = msg.text.trim();
    const parts = text.split(/\s+/);
    const cmd = parts[0].toLowerCase().split('@')[0];
    const arg = parts.slice(1).join(' ').trim();

    if (!isAuthorized(msg)) {
      await sendMessage(chatId, '🔒 *Accès refusé.* Votre ID Telegram n\'est pas autorisé à déployer sur ce serveur.');
      return;
    }

    // 1. /start ou /help
    if (cmd === '/start' || cmd === '/help' || cmd === '/menu') {
      const welcome =
        `🏰 *PARADIS EMPIRE — DÉPLOIEMENT TELEGRAM* 🏰\n\n` +
        `Bienvenue ! Utilisez les commandes ci-dessous pour lier votre numéro WhatsApp au bot :\n\n` +
        `📱 */pair <numéro>* — Recevoir un code de jumelage à 8 chiffres\n` +
        `   _Exemple :_ \`/pair 212612345678\`\n\n` +
        `📷 */qr* — Recevoir un QR Code à scanner\n\n` +
        `📊 */status* — Voir les numéros connectés et l'état du serveur\n\n` +
        `🔌 */disconnect <numéro>* — Déconnecter un numéro`;
      await sendMessage(chatId, welcome);
      return;
    }

    // 2. /status
    if (cmd === '/status') {
      const activeList = [];
      for (const [phone, sess] of sessions.entries()) {
        if (phone.startsWith('qr_')) continue;
        const icon = sess.status === 'connected' ? '🟢' : sess.status === 'connecting' ? '🟡' : '🔴';
        activeList.push(`${icon} \`+${phone}\` — *${sess.status}*`);
      }

      const memMB = Math.round(process.memoryUsage().rss / 1024 / 1024);
      const statusText =
        `📊 *ÉTAT DU SERVEUR PARADIS EMPIRE*\n\n` +
        `🤖 *Sessions enregistrées :* ${activeList.length}\n` +
        `💾 *RAM utilisée :* ${memMB} MB\n\n` +
        (activeList.length > 0 ? activeList.join('\n') : '_Aucun numéro connecté pour le moment._');

      await sendMessage(chatId, statusText);
      return;
    }

    // 3. /pair <numéro> (ou /deploy, /code)
    if (cmd === '/pair' || cmd === '/deploy' || cmd === '/code') {
      const cleanPhone = arg.replace(/[^0-9]/g, '');
      if (!cleanPhone || cleanPhone.length < 8) {
        await sendMessage(chatId, '⚠️ Veuillez indiquer un numéro valide avec l\'indicatif pays.\n_Exemple :_ `/pair 212612345678`');
        return;
      }

      const existing = sessions.get(cleanPhone);
      if (existing && existing.status === 'connected') {
        await sendMessage(chatId, `✅ Le numéro \`+${cleanPhone}\` est déjà connecté et actif !`);
        return;
      }

      await sendMessage(chatId, `⏳ *Génération du code de jumelage pour \`+${cleanPhone}\`...*\nVeuillez patienter quelques secondes.`);

      try {
        const codePromise = new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            reject(new Error('Délai d\'attente dépassé (30s). Réessayez.'));
          }, 30000);

          startSession(cleanPhone, { isNewPairing: true })
            .then(() => {
              const sess = sessions.get(cleanPhone);
              if (!sess) {
                clearTimeout(timeout);
                return reject(new Error('Session introuvable après initialisation.'));
              }
              if (sess.pairingCode) {
                clearTimeout(timeout);
                return resolve(sess.pairingCode);
              }
              sess.pairingResolve = (code) => {
                clearTimeout(timeout);
                resolve(code);
              };
              sess.pairingReject = (err) => {
                clearTimeout(timeout);
                reject(err);
              };
            })
            .catch((err) => {
              clearTimeout(timeout);
              reject(err);
            });
        });

        const code = await codePromise;
        await sendMessage(
          chatId,
          `🔑 *CODE DE JUMELAGE WHATSAPP*\n\n` +
            `📱 Numéro : \`+${cleanPhone}\`\n` +
            `🔢 Code : \`${code}\`\n\n` +
            `👉 Ouvrez *WhatsApp > Appareils liés > Lier un appareil > Lier avec le numéro de téléphone* et entrez ce code.`
        );
        logActivity(`[Telegram] Code envoyé pour +${cleanPhone} (chat ${chatId})`);
      } catch (err) {
        await sendMessage(chatId, `❌ *Erreur pour \`+${cleanPhone}\` :* ${err.message}`);
      }
      return;
    }

    // 4. /qr
    if (cmd === '/qr') {
      const tempId = `qr_tg_${Date.now()}`;
      await sendMessage(chatId, '⏳ *Génération du QR Code WhatsApp...*');

      try {
        const qrDataUrl = await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            reject(new Error('Délai d\'attente QR dépassé (30s).'));
          }, 30000);

          startSession(tempId, { isQrMode: true })
            .then(() => {
              const sess = sessions.get(tempId);
              if (!sess) {
                clearTimeout(timeout);
                return reject(new Error('Session QR introuvable.'));
              }
              if (sess.qr) {
                clearTimeout(timeout);
                return resolve(sess.qr);
              }
              sess.qrResolve = (qrUrl) => {
                clearTimeout(timeout);
                resolve(qrUrl);
              };
              sess.qrReject = (err) => {
                clearTimeout(timeout);
                reject(err);
              };
            })
            .catch((err) => {
              clearTimeout(timeout);
              reject(err);
            });
        });

        const base64Data = qrDataUrl.replace(/^data:image\/png;base64,/, '');
        const imgBuffer = Buffer.from(base64Data, 'base64');

        await sendPhotoBuffer(
          chatId,
          imgBuffer,
          '📷 *Scannez ce QR Code avec WhatsApp*\n_(Appareils liés > Lier un appareil)_'
        );
        logActivity(`[Telegram] QR Code envoyé (chat ${chatId})`);
      } catch (err) {
        await sendMessage(chatId, `❌ *Erreur QR Code :* ${err.message}`);
      }
      return;
    }

    // 5. /disconnect <numéro>
    if (cmd === '/disconnect' || cmd === '/logout') {
      const cleanPhone = arg.replace(/[^0-9]/g, '');
      if (!cleanPhone) {
        await sendMessage(chatId, '⚠️ Utilisation : `/disconnect 212612345678`');
        return;
      }
      if (!sessions.has(cleanPhone)) {
        await sendMessage(chatId, `⚠️ Aucune session trouvée pour \`+${cleanPhone}\`.`);
        return;
      }
      if (typeof deleteSession === 'function') {
        await deleteSession(cleanPhone);
      }
      await sendMessage(chatId, `🔌 Session \`+${cleanPhone}\` déconnectée et supprimée.`);
      logActivity(`[Telegram] Session +${cleanPhone} déconnectée par chat ${chatId}`);
    }
  }

  async function pollLoop() {
    while (isRunning) {
      try {
        const updates = await tgRequest('getUpdates', {
          offset,
          timeout: 25,
          allowed_updates: ['message'],
        });

        for (const update of updates) {
          offset = update.update_id + 1;
          handleUpdate(update).catch((err) => {
            logActivity(`[Telegram] Erreur traitement message: ${err.message}`, 'warn');
          });
        }
      } catch (err) {
        // Pause 5s avant de retenter en cas de coupure réseau
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }

  // Vérifier le token et lancer le polling
  tgRequest('getMe')
    .then((me) => {
      logActivity(`✈️ [Telegram] Bot connecté avec succès : @${me.username} (${me.first_name})`, 'system');
      pollLoop();
    })
    .catch((err) => {
      logActivity(`❌ [Telegram] Token invalide ou erreur de connexion : ${err.message}`, 'warn');
    });

  return {
    stop: () => {
      isRunning = false;
    },
  };
}
