**RackAttack Editor 0.5.17** : le simulateur garde l'attaque des sons d'usine, et la comparaison joue vraiment le même kit des deux côtés.

- **Simulateur, volume** : la modulation du volume par l'enveloppe 2 (celle de l'ampli) n'est plus ajoutée une deuxième fois. Le son init de Waldorf et la plupart des sons d'usine (Vol Mod −100 % depuis l'enveloppe 2) gardent leur attaque, comme sur la machine, au lieu d'un trou d'une dizaine de millisecondes.
- **Comparer au simulateur** : le plug-in envoie d'abord son kit à la machine (dans la mémoire d'édition, rien n'est enregistré dessus) et vérifie qu'il est bien arrivé. Les deux côtés jouent donc le même kit. Le kit passe en Mode MIDI Native le temps de comparer, puis revient comme avant.
- **Fichier de comparaison** : il contient aussi le kit comparé (`kit.syx`), les réglages du simulateur et la version du plug-in, pour pouvoir tout réécouter plus tard.
- **Mesurer mon RackAttack** : une étape de plus regarde l'ampli modulé par sa propre enveloppe, avec la vélocité, pour régler ce qui reste à mesurer.
- Tout ce qu'apportait la 0.5.16 reste : la nouvelle icône, l'export des sons en `.syx` dans la version web.

Si la mise à jour depuis le plug-in dit que GitHub ne répond pas, télécharge la version sur la page du site et installe-la à la main.
