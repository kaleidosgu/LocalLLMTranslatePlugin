# Local LLM Translate Plugin

[Retour à l’accueil et à la liste des langues](../../README.md)

Extension Chrome qui traduit le texte sélectionné ou des pages Web entières au moyen d’un modèle local et d’une API compatible avec OpenAI. La langue cible par défaut est le chinois.

**Remarque :** cette documentation existe en français, mais le français n’est pas encore proposé comme langue cible dans l’extension.

## Fonctionnalités

- Sélectionnez du texte puis cliquez sur l’icône flottante ou appuyez sur `Ctrl + Shift + E` dans Chrome sous Windows pour afficher le texte source et sa traduction.
- La fenêtre flottante permet de changer la langue cible, de copier la traduction et de remplacer la sélection dans un champ de saisie ou une zone modifiable.
- Le menu contextuel permet de traduire toute la page, de rétablir l’original ou d’afficher un passage avec sa traduction en chinois.
- La traduction de page propose un mode bilingue et des commandes pour mettre en pause, reprendre ou arrêter.
- Langues cibles disponibles : chinois, japonais, anglais, coréen, russe, espagnol, portugais et italien.

## Installation

Chrome 102 ou version ultérieure est requis. L’extension utilise Manifest V3 et est écrite en JavaScript, HTML et CSS. Elle ne nécessite ni compilation ni dépendance npm.

1. Démarrez un serveur de modèle local avec une API compatible avec OpenAI, tel qu’Ollama.
2. Ouvrez `chrome://extensions/`, activez le mode développeur, puis cliquez sur **Charger l’extension non empaquetée**. Sélectionnez la racine du dépôt contenant `manifest.json`.
3. Dans les paramètres de l’extension, indiquez l’URL de base de l’API et le nom d’un modèle installé. Enregistrez et testez la connexion. Pour Ollama, utilisez `http://127.0.0.1:11434/v1` ; la clé API peut rester vide.
4. Sélectionnez du texte sur une page pour le traduire. Vous pouvez modifier le raccourci dans `chrome://extensions/shortcuts`.

Seules les adresses HTTP(S) locales `localhost`, `127.0.0.1` et `[::1]` sont acceptées. Si Ollama renvoie HTTP 403, définissez `OLLAMA_ORIGINS` sur `chrome-extension://ID_de_l_extension`, puis redémarrez complètement Ollama.

## Développement et tests

Les tests nécessitent Node.js 18 ou une version ultérieure. Aucun processus de compilation n’est requis.

```sh
npm run check
npm test
```

Les pages internes de Chrome et le texte présent dans les images ne peuvent pas être traduits. Si le modèle continue à renvoyer une langue incorrecte, le passage concerné reste dans sa langue d’origine. Voir l’[architecture](../architecture.md), le [guide de contribution](../../CONTRIBUTING.md) et la [licence Apache 2.0](../../LICENSE).
