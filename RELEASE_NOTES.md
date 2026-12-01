**RackAttack Editor 0.5.19** : la séquence s'exporte en fichier MIDI, à glisser directement dans ton logiciel.

- **Bouton « .MID »** (à gauche de PLAY) : glisse-le sur une piste de ton logiciel, ou clique dessus pour enregistrer le fichier. Aussi dans OPTIONS du séquenceur.
- **Ce que contient le fichier** : une piste MIDI par son qui joue (avec son nom), et le tempo. Les notes sont sur le canal de la machine, ou sur le canal accordé en mode Notes, avec vélocité, durée, micro-décalage, swing et retrigs. Mute et solo sont respectés.
- **Les verrous en SysEx** : la RackAttack ne prend ses réglages de son qu'en SysEx, donc le fichier garde exactement ce que le plug-in envoie, juste avant chaque note. À la fin, les réglages du kit sont remis.
- **Toute la boucle** : le fichier dure jusqu'à ce que toutes les pistes retombent ensemble (longueurs différentes, conditions 1:4…), en mesures entières, 64 mesures au plus.
- **Dans quel logiciel** : Logic et Cubase rejouent les SysEx vers la machine (piste MIDI externe vers la RackAttack). Ableton Live et Bitwig ne gardent que les notes. Pense à arrêter le séquenceur du plug-in pour que rien ne joue en double.
- **Version web** : OPTIONS → « Télécharger la séquence en MIDI ».
- Tout ce qu'apportait la 0.5.18 reste : le son en cours d'édition en rouge, l'accès rapide fixe.

Si la mise à jour depuis le plug-in dit que GitHub ne répond pas, télécharge la version sur la page du site et installe-la à la main.
