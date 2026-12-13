# 🏰 PARADIS EMPIRE BOT — SYSTEM ARCHITECTURE & CODE MAP

> **Ce fichier sert de vue d'ensemble et de carte de référence pour l'architecture du projet.**  
> Il doit être mis à jour à chaque amélioration pour permettre une compréhension instantanée de l'état du projet sans avoir à relire l'intégralité du code source.

---

## 1. Vue d'Ensemble & Stack Technique

* **Moteur WhatsApp :** `@whiskeysockets/baileys` (Multi-Device, WebSocket client WhatsApp Web).
* **Serveur & Interface Web :** `Express.js` (Port `process.env.PORT || 3000`), SSE (`Server-Sent Events`) pour les logs en temps réel.
* **Base de Données :** SQLite via `sql.js` (Fichier `botdata.db`).
* **Gestion Multi-Comptes :** Sessions isolées dans le dossier `./sessions/<phone>/` avec `useMultiFileAuthState`.
* **Hébergement :** Déploiement automatique sur **Render** via la branche `main` de GitHub.

---

## 2. Structure des Fichiers

| Fichier / Dossier | Rôle principal |
| :--- | :--- |
| `index.js` (~6300 lignes) | Cœur du bot : gestionnaire de socket Baileys, routage des commandes, modules de défense, serveur Express. |
| `db.js` (~520 lignes) | Couche de données SQLite : gestion des warnings, sudos, allowed users, blacklist permanente, settings. |
| `botdata.db` | Fichier de base de données SQLite physique persistant les états. |
| `public/` | Interface Web du Dashboard : `index.html`, `app.js`, `admin.html`, `comptes.html`, `style.css`. |
| `public/blacklist.vcf` | Fichier de contacts vCard 3.0 contenant la liste noire globale (`FN:مؤبد//مبند`). |
| `sessions/` | Répertoires d'authentification Baileys pour chaque numéro WhatsApp connecté. |

---

## 3. Carte de Code `index.js` (Index des Lignes & Fonctions)

* **Lignes 1 - 200 :** Imports, configuration de base, caches mémoire (`groupMetadataCache`, `botDeviceCheckCache`, `groupBlacklistCheckCooldown`, etc.), listes noires en dur (`BLACKLISTED_TABNEED_NUMBERS`).
* **Lignes 201 - 650 :** Gestion du cycle de vie des sessions Baileys (`createSession`, reconnexion, gestion QR et Pairing Code, keep-alive de présence).
* **Lignes 651 - 1000 :** Réception des messages (`messages.upsert` -> `handleSessionMessages`), filtrage précoce de la blacklist, résolution des LIDs en numéros réels.
* **Lignes 1001 - 1800 :**
  - Protection Anti-Tabneed & Anti-Ban Group (`isTabneedCmd`).
  - Routage des commandes (`.menu`, `.status`, `.deploy`, `.scan`, `.kick`, `.ban`, `.blacklistontact`, etc.).
  - Sécurité des expulsions (`safeGroupParticipantsRemove`).
* **Lignes 1801 - 2500 :**
  - Vérification & purge Blacklist (`checkAndPurgeBlacklistInGroup`).
  - Module de défense Tabneed / Crash / Exploit (`handleTabneedCommandAttempt`).
  - Défense Sudo (`handleSudoDefense`).
* **Lignes 2501 - 3050 :**
  - Module Anti-Bot & détection d'appareils liés via USync (`checkUserHasLinkedDevices`, `executeAntiBotBatchProcedure`).
  - Surveillance des entrées de groupe (`handleAntiBotParticipantCheck`).
* **Lignes 3051 - 4200 :**
  - Gestionnaires de commandes d'administration et Sudo (`handleHelpCommand`, `handleDeleteMessageCommand`, `handleBlacklistCommand`, `handleBlacklistContactCommand`, `handleBanCommand`, `handleUnbanCommand`, `handleDeployCommand`).
* **Lignes 4201 - 5600 :**
  - Scanner manuel (`handleScanCommand`), gestion des requêtes d'adhésion (`handleRequestsCommand`), Anti-Lien, Anti-Contact, Anti-Spam.
* **Lignes 5601 - 6140 :**
  - Routes API Express (`/api/sessions`, `/api/deploy`, `/api/logs`, etc.) et interface statique.
* **Lignes 6141 - 6330 :**
  - Scanner périodique d'arrière-plan (`startPeriodicAntiBotScanner`).
  - Point d'entrée de démarrage (`startServer`).

---

## 4. Modules de Sécurité & Règles d'Or

### A. Protection Anti-Ban & Pression Serveur (Allègement des requêtes)
1. **Scanner périodique (10 minutes) :**
   - Ne tourne plus toutes les 20 secondes, mais toutes les **10 minutes** (`600 000 ms`).
   - Utilise le cache mémoire des groupes (`groupMetadataCache`) pour éviter de solliciter `groupFetchAllParticipating` en permanence.
   - Ignore les participants déjà vérifiés il y a moins de 30 minutes (`botDeviceCheckCache`).
   - Temporisation de 1.5s entre chaque groupe et 1.2s entre les paquets USync.
2. **Filtrage des commandes malveillantes (Préfixe obligatoire) :**
   - Un utilisateur qui écrit `ban` ou `demoteall` dans une conversation ordinaire n'est **jamais** inquiété.
   - Seuls les messages commençant par un préfixe de commande (`.`, `!`, `/`, `#`) comme `.ban`, `.banbg`, `.bangb`, `.tabneed`, `.crash`, `.nuke` sont interceptés et neutralisés.
3. **Throttling Blacklist dans les groupes :**
   - `checkAndPurgeBlacklistInGroup` possède un cooldown de **3 minutes** par groupe sur les messages ordinaires pour éviter de scanner la liste des participants à chaque message.
4. **Cache 15 min Anti-Bot sur les messages :**
   - Lors de la réception de messages ordinaires, `checkUserHasLinkedDevices` utilise le cache local (`forceFresh = false`) sans interroger les serveurs Meta.
5. **Kicks silencieux Anti-Bot (Suppression de `وينو عندو بوت`) :**
   - L'expulsion groupée d'Anti-Bot ne publie plus de message textuel taguant les membres avant le kick. Cela élimine les requêtes de messages sortants et évite que les membres expulsés ne signalent ("Report") le compte du bot.

### B. Protection Sudo & Immunité
- Les membres de la liste **Sudo** (`isSudo()`) et de la **Whitelist Permanente** (`isPermanentWhitelisted()`) sont protégés à 100% :
  - Impossibles à kicker, demote ou blacklister.
  - Autorisés à utiliser des appareils liés (WhatsApp Web / PC / Bot).
  - Immunisés contre l'anti-lien, l'anti-spam et l'anti-contact.
- En cas de tentative d'expulsion d'un Sudo par un admin non-sudo, le bot révoque instantanément l'admin (`handleSudoDefense`).

### C. Blacklist Globale & Contacts VCF
- Les numéros blacklistés sont exclus automatiquement dès qu'ils envoient un message, rejoignent un groupe ou sont détectés lors du scan.
- Commande `.blacklistontact` : exporte tous les contacts de la liste noire dans un fichier `blacklist_contacts.vcf` où chaque contact est nommé **`مؤبد//مبند`**.

---

## 5. Journal des Dernières Modifications

* **2026-12-13 : Ajout de la commande exclusive `.زرف`**
  - Réservée uniquement au compte bot connecté (`isOwner || isFromMe`).
  - Renomme le groupe en `مزروفات جيلال`, rétrograde tous les autres administrateurs (sauf le bot), et envoie `Media/zarf.mp4` en note vidéo (`ptv: true`).

* **2026-12-01 : Intégration du Bot Telegram de Déploiement (`telegram.js` / `@Jellal_fer`)**
  - **1. Module `telegram.js` (0 dépendance externe, `fetch` natif Node.js) :**
    - Permet de lier et gérer les numéros WhatsApp directement depuis Telegram sans passer par l'interface web.
    - Commandes disponibles : `/start`, `/help`, `/pair <numéro>` (code à 8 chiffres), `/qr` (envoi d'image PNG du QR code), `/status` (liste des sessions et RAM), `/disconnect <numéro>`.
    - Configuration via `TELEGRAM_BOT_TOKEN` (et optionnellement `TELEGRAM_ALLOWED_IDS` pour restreindre l'accès par ID Telegram) dans `.env`.

* **2026-11-25 : Système Anti-Service & Anti-AutoRéponse des Autres Bots (.antiservice [on/off])**
  - **1. Neutralisation des Transactions et Auto-Réponses de Bots :**
    - Nouvelle commande d'administration de groupe : `.antiservice on`, `.antiservice off` et `.antiservice` (statut actuel).
    - Détecte et supprime automatiquement toute auto-réponse (AutoResponder, WhatsAuto, WhatsApp Business messages automatiques en arabe, français, anglais).
    - Intercepte et bloque toutes les transactions de bots (reçus de paiement, recharges, points, numéros de transactions, commandes, messages de facturation).
    - Intercepte structurellement tous les messages interactifs exclusifs aux bots (`buttonsMessage`, `templateMessage`, `listMessage`, `interactiveMessage`, `orderMessage`, etc.).
    - Cooldown anti-flood de 30 secondes pour les notifications afin d'éviter toute boucle de spam dans le chat.
    - Persistance SQLite dans `botdata.db` via `isAntiServiceEnabled(groupId)` et `setAntiServiceEnabled(groupId, enabled)`.
    - Intégration complète dans le menu `.help` / `.menu` et dans la commande `.status`.
    - Immunité totale préservée pour le Bot, les Sudo et la Trust List permanente.

* **2026-11-20 : Résolution de l'Inaccessibilité par le Numéro Connecté & Optimisation Majeure de la Réactivité (Zéro Latence)**
  - **1. Correction de l'utilisation par le numéro connecté (Owner / Téléphone principal) :**
    - Suppression du blocage prématuré `if (m.type === 'append') return;` qui rejetait systématiquement toutes les commandes envoyées depuis le téléphone principal WhatsApp du bot (les messages sortants du téléphone arrivent souvent avec `type: 'append'`). Les commandes récentes (`ageSec <= 60s`) envoyées par le compte connecté sont désormais traitées immédiatement.
    - Correction de la résolution de l'expéditeur (`rawSender`) en message privé : lorsque `isFromMe = true`, `rawSender` pointe toujours vers le compte bot lui-même (`sock.user.id` / `botPhone`) au lieu de pointer vers le destinataire (`jid`).
    - Renforcement de `isSelfUser(sock, targetJid, botPhoneParam)` : identification infaillible des comptes bot à travers les LIDs, JIDs multi-appareils (`:1@s.whatsapp.net`), numéros bruts et toutes les sessions actives.
    - Bypass immédiat et attribution instantanée des permissions (`isOwner = true`, `senderIsSudo = true`, `senderIsAdmin = true`), court-circuitant tout appel réseau USync/LID pour le numéro connecté.
  - **2. Élimination des goulots d'étranglement et accélération de la vitesse de réponse :**
    - **Files d'attente isolées par conversation (`Map<jid, Promise>`) dans `wrapSocketForAntiBan` :** Le bot ne bloque plus tous les groupes et discussions derrière un seul message en cours d'envoi. Chaque chat a sa file indépendante.
    - **Présence 'composing' non-bloquante :** L'indicateur d'écriture est envoyé de manière asynchrone sans bloquer l'envoi du message réel.
    - **Envois immédiats prioritaires :** Les réactions emoji (`react`), suppressions de messages (`delete`) et messages urgents sont envoyés instantanément (0ms de latence artificielle).
    - **Timeouts stricts de sécurité :** Ajout de timeouts (15s sur `sendMessage`, 2.5s sur `groupMetadata`, 1.5s sur `executeUSyncQuery`) pour garantir qu'aucune requête WhatsApp lente ne puisse paralyser le bot.
    - **Exécution asynchrone des commandes lourdes (`.song`, `.sp`, `.s`) :** Les téléchargements audio et générations de packs de stickers s'exécutent en tâche de fond avec gestion d'erreurs, laissant la boucle de messages libre de répondre instantanément aux autres commandes (`.menu`, `.ping`, `.status`, etc.).

* **2026-11-19 : Intégration Multimédia Avancée (Stickers & Musique YouTube)**
  - **1. Créateur de Sticker avec Description (.s / .sticker) :**
    - Permet de créer un sticker WhatsApp directement en répondant à une image, une vidéo courte (<= 10s) ou un GIF, ou en l'envoyant directement avec caption.
    - Supporte une description personnalisée pour le nom du pack et de l'auteur (ex: `.s Mon Sticker` ou `.s Pack | Auteur`), avec métadonnées par défaut de l'Empire.
  - **2. Générateur de Packs de Stickers Thématiques (.sp <nom>) :**
    - Recherche et génère instantanément une collection de 5 stickers au format WebP transparents pour n'importe quelle requête (ex: `.sp Shisui`, `.sp Luffy`, `.sp Cat`).
    - Tous les stickers générés via `.sp` portent obligatoirement la signature / description : **`✨ 𝕵𝖊𝖑𝖑𝖆𝖑 𝕱𝖊𝖗𝖓𝖆𝖓𝖉𝖊𝖟 ✨`**.
    - Espacement de 800ms entre les envois pour éviter tout blocage ou détection de flood.
  - **3. Téléchargeur de Musique YouTube (.song <nom ou lien>) :**
    - Permet de télécharger et d'envoyer n'importe quelle musique ou chanson en MP3 sur WhatsApp (ex: `.song ignite alan walker` ou lien YouTube direct `https://youtu.be/...`).
    - Affiche une fiche de présentation détaillée avec la miniature originale de la vidéo, le titre, la chaîne, la durée et les vues.
    - Utilise `yt-search` pour la recherche et `yt-dlp` pour un encodage MP3 haute fidélité. Limite de sécurité fixée à 10 minutes pour préserver les performances du serveur.
  - **4. Optimisation Docker :**
    - Mise à jour de `Dockerfile` avec installation native de `ffmpeg`, `python3` et `yt-dlp` pour supporter ces fonctionnalités en environnement conteneurisé/Render.

* **2026-11-15 : Déploiement des 9 Fonctionnalités Majeures de Sécurité & Modération Avancée (Paradis Empire v2)**
  - **1. Système de Mute Temporaire (.mute / .unmute) :**
    - Commandes `.mute @user [temps]` (ex: `.mute 10m`, `.mute 2h`, ou en réponse à un message) et `.unmute @user`.
    - Suppression automatique et silencieuse de tous les messages envoyés par les membres sous le coup d'un mute dans le groupe.
    - Sudo, Bot Owner et Whitelist permanente immunisés à 100%. Persistance SQLite et cache mémoire pour vérification à latence nulle.
  - **2. Fermeture / Ouverture Programmée du Groupe (.sleep) :**
    - Commandes `.sleep [HH:MM-HH:MM]` (ex: `.sleep 23:00-07:00`), `.sleep off` et `.sleep status`.
    - Planificateur d'arrière-plan intelligent vérifiant toutes les 30 secondes l'heure locale de Casablanca (`Africa/Casablanca`, UTC+1).
    - Bascule automatique en mode annonce (`announcement`) à l'heure d'extinction avec message d'empire, et réouverture en mode normal (`not_announcement`) à l'heure de réveil avec salutation matinale.
  - **3. Notification de Déconnexion & Contrôle de Santé (.ping / .health) :**
    - Alerte automatique envoyée aux numéros Sudo via une session active si un compte bot est déconnecté (`DisconnectReason.loggedOut`) ou subit 5 échecs de reconnexion consécutifs.
    - Commande `.ping` / `.health` affichant la latence (ms), l'uptime du serveur, le nombre de sessions actives, l'utilisation RAM (Heap/RSS) et le statut SQLite.
  - **4. Diffusion Générale Multi-Groupes (.broadcast / .bc) :**
    - Réservé aux Sudo : diffuse un texte ou transfère un média (image, vidéo, sticker) avec légende dans toutes les groupes où le bot est présent.
    - Temporisation anti-ban de 1.5 seconde entre chaque groupe pour préserver le score de réputation WhatsApp.
  - **5. Nettoyage Automatique des Messages Système (.autoclean on/off) :**
    - Suppression automatique et instantanée des messages système WhatsApp (`messageStubType`) : arrivées, départs, changements de photo/sujet/description, codes de sécurité.
  - **6. Mode Verrouillage d'Urgence (.lockdown / .urgence & .unlockdown / .reopen) :**
    - `.lockdown` : Ferme instantanément le groupe aux admins, révoque et régénère le lien d'invitation pour couper l'accès aux assaillants, active Anti-Link et Anti-Spam au maximum, et publie la bannière d'alerte rouge.
    - `.unlockdown` : Rétablit le groupe en mode ouvert pour tous les membres dans l'ordre et le respect.
  - **7. Anti-Suppression Confidentiel vers le Numéro du Bot (Anti-Delete) :**
    - Intercepte les messages révoqués (`protocolMessage.type === 0`).
    - Récupère le message d'origine, l'expéditeur, l'heure et les médias associés dans `recentMessagesStore`.
    - Envoie le rapport détaillé **exclusivement dans la discussion privée du propre numéro connecté au bot** (`sock.user.id`), garantissant 0% de spam dans les groupes et une confidentialité totale pour l'administrateur.
  - **8. Riposte Miroir & Contre-Attaque (Counter-Strike) :**
    - Détecte les charges malveillantes (flood unicode invisible >1500 caractères, payloads géants >25000 chars, crash links `wa.me/settings`).
    - Supprime l'attaque du groupe, expulse l'attaquant, l'inscrit dans la Blacklist globale, lui renvoie son propre script dans son chat privé avec le message de riposte miroir d'avertissement, puis le bloque.
  - **9. Neutralisation des Actions & Requêtes Anormales sur les Groupes :**
    - Détection de burst flooding (>5 requêtes en 3 secondes par un membre non-admin) : suppression immédiate et mute temporaire automatique de 5 minutes en cas de récidive.

* **2026-11-13 : Extension de la Sudo List & Trust List**
  - Ajout des numéros à la Sudo List & Trust List permanente : `212628174140`, `212626297553` (déjà présent), `212784757103`, `212709126381`, `212778756917`.

* **2026-11-13 : Résolution des doublons, ajout Sudo et commande Admin .del**
  - **Correction des doublons de messages / erreurs multiples :** Intégration d'un cache de déduplication global inter-sessions (`processedMessagesCache`), verrouillage d'exécution anti-concurrence (`activeCommandLocks`) pour `.scan` et `.requests`, et filtrage des messages de synchronisation/historiques (`m.type === 'append'` ou âge > 120s).
  - **Ajout à la Sudo List & Trust List permanente :** Inscription de `+212 730-157150` (`212730157150`) avec tous les privilèges d'immunité et de confiance.
  - **Nouvelle commande Admin `.del` (alias `.delete`, `.suppr`) :** Permet aux admins de groupe et aux sudos de supprimer n'importe quel message indésirable en y répondant par `.del`. Le bot supprime le message cité via révocation administrateur et supprime également la commande `.del`.

* **2026-11-11 : Harmonisation des messages de détection (WhatsApp Web)**
  - Remplacement des mentions "Robot / Bot" dans les résultats `.scan`, `.requests` et alertes d'adhésion par la mention explicite : `يستخدم فقط واتساب ويب (WhatsApp Web)`.
  - Explication des limites protocolaires : WhatsApp ne fournissant aucun tag "Windows/Mac/Linux" aux tiers, la distinction automatique par OS est impossible côté protocole ; la modération s'appuie sur la Trust List et le statut de modération (`.antibot on/off`).

* **2026-11-10 : Mise à jour de la Sudo List & Trust List Permanente**
  - Ajout des numéros à la Sudo List et Trust List permanente : `+212788991779`, `+212626388283`, `+212709439701`, `+212699917192`, `+212607843575`.
  - Retrait des numéros révoqués : `+212717716959`, `+212775395922`, `+212701645211`, `+212656476122`.
  - Confirmation du statut Trust List : tout membre de la Sudo List bénéficie automatiquement de 100% d'immunité et d'autorisation des linked devices.

* **2026-11-09 : Allègement drastique de la pression réseau (Anti-Ban du numéro WhatsApp)**
  - Augmentation de l'intervalle du scanner en arrière-plan de **20 secondes à 10 minutes**.
  - Remplacement des requêtes `groupFetchAllParticipating` systématiques par l'utilisation intelligente de `groupMetadataCache`.
  - Restriction de la détection Anti-Tabneed aux messages avec préfixe (`.ban`, `.banbg`, `.bangb`, etc.), permettant aux utilisateurs de discuter avec le mot `ban` sans faux positif.
  - Ajout d'un cooldown de 3 minutes sur `checkAndPurgeBlacklistInGroup` lors du flux de messages normal.
  - Activation du cache local 15 min sur `checkUserHasLinkedDevices` dans le module Anti-Bot en temps réel.
  - Suppression de l'envoi du message `(وينو عندو بوت)` avant les expulsions Anti-Bot pour supprimer les signalements d'utilisateurs et économiser les messages sortants.
  - Création du fichier de bord architectural `PROJECT_OVERVIEW.md`.

