# Relais eToro

Petit serveur (Cloudflare Worker) qui lit ton compte eToro avec tes clés API et renvoie le portefeuille à l'appli.
Les clés restent dans Cloudflare (secrets), jamais dans ce dépôt ni sur le téléphone.

Secrets à créer dans le Worker : `ETORO_API_KEY`, `ETORO_USER_KEY`, `APP_TOKEN`.
