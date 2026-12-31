# Contrôle des paquets 0.3.32 et de l’export Unity

Essais du 31 décembre 2026 sur les [paquets publiés](https://github.com/dunkean/magna-urbis/releases/tag/desktop-v0.3.32). Les trois empreintes SHA-256 concordent avec les listes de la version. Ces essais ne portent pas sur les changements de la future version.

## Windows x64

Pour préserver l’installation 0.3.5 du poste, le programme NSIS a été lancé dans un profil Wine jetable sous Ubuntu 24.04. L’installation automatique de WebView2 dans un premier profil vide échoue dans le programme Microsoft sous Wine. Dans un second profil, le runtime 159.0.4402.78 extrait du paquet a été mis en place et enregistré avant de lancer NSIS. L’installation silencieuse a alors créé les ressources, les deux moteurs, le désinstalleur et l’entrée de désinstallation avec la version 0.3.32.

L’application installée a ensuite été copiée avec toutes ses ressources sur Windows. Le contrôle `node web/scripts/v2_desktop_check.mjs --binary=<chemin-absolu> --timeout=90000` crée des dossiers neufs pour les données, le cache et le profil WebView2. L’interface démarre sans modules optionnels, le service Rust fournit 4 096 hauteurs et s’arrête à la fermeture de la fenêtre. La sonde du module facultatif absent signale bien son indisponibilité.

Ce contrôle ne qualifie ni l’installation native de WebView2 sur un Windows vierge, ni une mise à niveau de la version du poste.

## Linux x64

Ubuntu 24.04 en conteneur Docker sous WSL2, utilisateur ordinaire, écran virtuel Xvfb 1 280 × 820, Openbox et rendu logiciel Mesa. Dossiers utilisateur distincts, sans moteur préinstallé.

| Paquet | Procédure | Résultat |
| --- | --- | --- |
| DEB | Installation avec les dépendances APT, `dpkg -V magna-urbis-v2`, démarrage depuis `/usr/bin` | Contrôle d’intégrité sans écart, éditeur visible, service embarqué `rust-native` sur la boucle locale, arrêt des deux processus après Alt+F4 |
| AppImage | Retrait du DEB, extraction avec `--appimage-extract`, exécution de `squashfs-root/AppRun` | Éditeur visible, réponse de `/status` du moteur inclus dans l’image, arrêt des deux processus après Alt+F4 |

Dans l’AppImage, deux modules GIO du système hôte ne se chargent pas. `libgiolibproxy.so` attend un symbole de nghttp2 et `libdconfsettings.so` un symbole de GLib. Ces avertissements n’ont pas empêché le démarrage. L’usage d’un proxy système et la lecture des préférences dconf restent à vérifier. L’extraction ne teste pas le montage FUSE. Le test sous WSL ne couvre ni une session graphique Linux native ni l’accélération GPU.

## Export depuis le navigateur

Sur V2 locale avec Chrome et la RTX 3090, ouverture du projet `mont.muproj` et choix du cadre libre dans la fenêtre d’export. Le cadre affichait 1,04 × 1,86 km. Le paquet Unity téléchargé pèse 1 201 709 octets. L’archive gzip contient le maillage OBJ et ses matériaux MTL. L’import dans Unity Editor reste un contrôle distinct.

Pour reproduire ce parcours, lancer depuis `web` avec le serveur local en marche et le chemin du projet disponible.

```sh
node scripts/v2_export_check.mjs --url "http://127.0.0.1:5368/v2.html?ui=full" --project out/christmas-video/mont.muproj --formats unity
```
