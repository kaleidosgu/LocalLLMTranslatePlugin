# Local LLM Translate Plugin

[Torna alla pagina iniziale e all’elenco delle lingue](../../README.md)

Estensione Chrome che traduce il testo selezionato o intere pagine Web tramite un modello locale e un’API compatibile con OpenAI. La lingua di destinazione predefinita è il cinese.

## Funzioni

- Seleziona un testo e fai clic sull’icona mobile oppure premi `Ctrl + Shift + E` in Chrome per Windows per vedere l’originale e la traduzione.
- Nella finestra mobile puoi cambiare la lingua di destinazione, copiare la traduzione e sostituire la selezione in un campo di input o in un’area modificabile.
- Il menu contestuale permette di tradurre tutta la pagina, ripristinare l’originale o mostrare un brano insieme alla traduzione cinese.
- La traduzione della pagina offre la modalità bilingue e i comandi per mettere in pausa, riprendere o interrompere.
- Lingue di destinazione: cinese, giapponese, inglese, coreano, russo, spagnolo, portoghese e italiano.

## Installazione

È richiesto Chrome 102 o successivo. L’estensione usa Manifest V3 ed è scritta in JavaScript, HTML e CSS. Non servono compilazione né dipendenze npm.

1. Avvia un server locale per il modello con API compatibile con OpenAI, ad esempio Ollama.
2. Apri `chrome://extensions/`, attiva la modalità sviluppatore e scegli **Carica estensione non pacchettizzata**. Seleziona la radice del repository, dove si trova `manifest.json`.
3. Nelle impostazioni dell’estensione inserisci l’URL di base dell’API e il nome di un modello installato. Salva e verifica la connessione. Per Ollama usa `http://127.0.0.1:11434/v1`; la chiave API può essere lasciata vuota.
4. Seleziona un testo nella pagina per tradurlo. Puoi modificare la scorciatoia in `chrome://extensions/shortcuts`.

Sono accettati solo indirizzi HTTP(S) locali: `localhost`, `127.0.0.1` e `[::1]`. Se Ollama restituisce HTTP 403, imposta `OLLAMA_ORIGINS` su `chrome-extension://ID_dell_estensione` e riavvia Ollama completamente.

## Sviluppo e test

Per i test è richiesto Node.js 18 o successivo. Il codice non richiede compilazione.

```sh
npm run check
npm test
```

Non è possibile tradurre le pagine interne di Chrome o il testo contenuto nelle immagini. Se il modello continua a restituire una lingua errata, il brano interessato rimane nella lingua originale. Consulta l’[architettura](../architecture.md), la [guida ai contributi](../../CONTRIBUTING.md) e la [licenza Apache 2.0](../../LICENSE).
