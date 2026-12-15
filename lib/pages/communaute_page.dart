import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../core/app_state.dart';
import '../core/pricing.dart';
import '../core/theme.dart';
import '../services/api.dart';
import '../widgets/app_header.dart';
import '../widgets/country_picker.dart';
import '../widgets/whatsapp.dart';

/// Mur des entrepreneurs : ceux qui ont déjà lancé parlent de leurs problèmes.
class CommunautePage extends StatefulWidget {
  const CommunautePage({super.key});

  @override
  State<CommunautePage> createState() => _CommunautePageState();
}

class _CommunautePageState extends State<CommunautePage> {
  final TextEditingController _prenom = TextEditingController();
  final TextEditingController _email = TextEditingController();
  final TextEditingController _activite = TextEditingController();
  final TextEditingController _message = TextEditingController();

  String _metier = 'restauration';
  String _anciennete = 'Moins de 6 mois';
  bool _consentement = true;
  bool _envoi = false;
  List<Map<String, dynamic>> _recits = const <Map<String, dynamic>>[];
  bool _chargementRecits = true;

  @override
  void initState() {
    super.initState();
    _chargerRecits();
  }

  @override
  void dispose() {
    _prenom.dispose();
    _email.dispose();
    _activite.dispose();
    _message.dispose();
    super.dispose();
  }

  Future<void> _chargerRecits() async {
    try {
      final reponse = await Supabase.instance.client
          .from('entrepreneur_stories')
          .select(
            'prenom, pays_label, metier_label, anciennete, message, created_at',
          )
          .eq('statut', 'PUBLIE')
          .order('created_at', ascending: false)
          .limit(12);
      if (!mounted) return;
      setState(() {
        _recits = (reponse as List<dynamic>)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList(growable: false);
        _chargementRecits = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _chargementRecits = false);
    }
  }

  Future<void> _envoyer() async {
    final pays = CountryStore.pays.value;
    if (_prenom.text.trim().length < 2) {
      _toast('Renseignez votre prénom.');
      return;
    }
    if (_activite.text.trim().length < 3) {
      _toast('Précisez votre activité.');
      return;
    }
    if (_message.text.trim().length < 20) {
      _toast('Décrivez votre problème en quelques phrases.');
      return;
    }
    if (_email.text.trim().isNotEmpty &&
        !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]{2,}$')
            .hasMatch(_email.text.trim())) {
      _toast('Vérifiez votre email.');
      return;
    }

    setState(() => _envoi = true);
    try {
      final message = await ApiService.publierTemoignage(
        prenom: _prenom.text.trim(),
        email: _email.text.trim(),
        paysCode: pays.code,
        metierCode: _metier,
        metierLabel: _activite.text.trim(),
        anciennete: _anciennete,
        message: _message.text.trim(),
        consentPublication: _consentement,
      );
      if (!mounted) return;
      _toast(message);
      _message.clear();
    } catch (erreur) {
      if (!mounted) return;
      _toast(
        erreur is ApiException ? erreur.message : 'Envoi impossible.',
        couleur: K.danger,
      );
    } finally {
      if (mounted) setState(() => _envoi = false);
    }
  }

  void _toast(String message, {Color couleur = K.or}) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: couleur == K.or ? null : couleur,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: PatternBackground(
        child: SafeArea(
          bottom: false,
          child: SingleChildScrollView(
            child: Column(
              children: <Widget>[
                const AppHeader(),
                Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 860),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(20, 22, 20, 80),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          const Text(
                            'Vous avez déjà lancé votre activité ?',
                            style: TextStyle(
                              color: K.sand,
                              fontSize: 29,
                              fontWeight: FontWeight.w900,
                              height: 1.15,
                            ),
                          ),
                          const SizedBox(height: 10),
                          const Text(
                            'Parlez de votre métier, de ce qui bloque et de ce que vous avez appris. '
                            'Les retours utiles sont relus puis publiés pour aider d’autres entrepreneurs.',
                            style: TextStyle(
                              color: K.mist,
                              fontSize: 13.5,
                              height: 1.6,
                            ),
                          ),
                          const SizedBox(height: 22),
                          _formulaire(),
                          const SizedBox(height: 34),
                          const Text(
                            'Ils ont lancé, ils racontent',
                            style: TextStyle(
                              color: K.sand,
                              fontSize: 21,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                          const SizedBox(height: 12),
                          if (_chargementRecits)
                            const Center(
                              child: Padding(
                                padding: EdgeInsets.all(22),
                                child: CircularProgressIndicator(color: K.gold),
                              ),
                            )
                          else if (_recits.isEmpty)
                            const GlassCard(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  Icon(
                                    Icons.forum_rounded,
                                    color: K.emeraudeDeep,
                                    size: 26,
                                  ),
                                  SizedBox(height: 10),
                                  Text(
                                    'Les premiers retours arrivent bientôt.',
                                    style: TextStyle(
                                      color: K.text,
                                      fontSize: 15,
                                      fontWeight: FontWeight.w900,
                                    ),
                                  ),
                                  SizedBox(height: 6),
                                  Text(
                                    'Partagez votre parcours ou une astuce dans le formulaire ci-dessus : '
                                    'les retours utiles sont relus puis publiés pour aider d’autres entrepreneurs.',
                                    style: TextStyle(
                                      color: K.muted,
                                      fontSize: 12.5,
                                      height: 1.55,
                                    ),
                                  ),
                                ],
                              ),
                            )
                          else
                            for (final recit in _recits) _carteRecit(recit),
                          const SizedBox(height: 22),
                          const AideWhatsApp(pleinLargeur: true),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _formulaire() {
    return GlassCard(
      miseEnAvant: true,
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          const Text(
            'Racontez votre expérience',
            style: TextStyle(
              color: K.sand,
              fontSize: 16,
              fontWeight: FontWeight.w900,
            ),
          ),
          const SizedBox(height: 4),
          const Text(
            'Votre message est modéré avant publication. Vous pouvez aussi laisser un email pour être recontacté.',
            style: TextStyle(color: K.muted, fontSize: 11, height: 1.45),
          ),
          const SizedBox(height: 14),
          Row(
            children: <Widget>[
              Expanded(
                child: TextField(
                  controller: _prenom,
                  style: const TextStyle(color: K.text),
                  decoration: champ(
                    label: 'Prénom',
                    icone: Icons.person_outline_rounded,
                  ),
                ),
              ),
              const SizedBox(width: 10),
              const PaysSelector(compact: true),
            ],
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            style: const TextStyle(color: K.text),
            decoration: champ(
              label: 'Email (optionnel)',
              hint: 'Pour être recontacté',
              icone: Icons.alternate_email_rounded,
            ),
          ),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: _metier,
            dropdownColor: K.surface,
            style: const TextStyle(color: K.text),
            decoration: champ(
              label: 'Votre métier',
              icone: Icons.work_outline_rounded,
            ),
            items: secteurs
                .map(
                  (s) => DropdownMenuItem<String>(
                    value: s.code,
                    child: Text(
                      s.label,
                      style: const TextStyle(color: K.text, fontSize: 12.5),
                    ),
                  ),
                )
                .toList(growable: false),
            onChanged: (v) => setState(() => _metier = v ?? _metier),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _activite,
            style: const TextStyle(color: K.text),
            decoration: champ(
              label: 'Votre activité précise',
              hint: 'Ex : maquis de quartier, salon de coiffure…',
              icone: Icons.storefront_rounded,
            ),
          ),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: _anciennete,
            dropdownColor: K.surface,
            style: const TextStyle(color: K.text),
            decoration: champ(
              label: 'Vous avez lancé depuis',
              icone: Icons.timelapse_rounded,
            ),
            items:
                const <String>[
                      'Moins de 6 mois',
                      '6 à 12 mois',
                      '1 à 3 ans',
                      'Plus de 3 ans',
                    ]
                    .map(
                      (v) => DropdownMenuItem<String>(
                        value: v,
                        child: Text(
                          v,
                          style: const TextStyle(color: K.text, fontSize: 12.5),
                        ),
                      ),
                    )
                    .toList(growable: false),
            onChanged: (v) => setState(() => _anciennete = v ?? _anciennete),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _message,
            maxLines: 6,
            maxLength: 1200,
            style: const TextStyle(color: K.text),
            decoration: champ(
              label: 'Votre problème ou votre retour',
              hint: 'Ce qui bloque, ce que vous avez essayé, ce dont vous auriez besoin…',
              icone: Icons.forum_outlined,
              multiligne: true,
            ),
          ),
          CheckboxListTile(
            value: _consentement,
            onChanged: (v) => setState(() => _consentement = v ?? false),
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            activeColor: K.or,
            title: const Text(
              'J’accepte que mon message soit publié sur le site.',
              style: TextStyle(color: K.mist, fontSize: 11.5),
            ),
          ),
          const SizedBox(height: 6),
          SizedBox(
            width: double.infinity,
            child: OrButton(
              label: _envoi ? 'Envoi…' : 'Envoyer mon retour',
              icone: Icons.send_rounded,
              onPressed: _envoi ? null : _envoyer,
            ),
          ),
        ],
      ),
    );
  }

  Widget _carteRecit(Map<String, dynamic> recit) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: GlassCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              children: <Widget>[
                const Icon(Icons.format_quote_rounded, color: K.gold, size: 18),
                const SizedBox(width: 6),
                Text(
                  '${recit['prenom'] ?? ''}',
                  style: const TextStyle(
                    color: K.sand,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    '${recit['metier_label'] ?? ''} · ${recit['pays_label'] ?? ''}',
                    style: const TextStyle(color: K.faint, fontSize: 10.5),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 7),
            Text(
              '${recit['message'] ?? ''}',
              style: const TextStyle(color: K.mist, fontSize: 12, height: 1.55),
            ),
            if (recit['anciennete'] != null) ...<Widget>[
              const SizedBox(height: 6),
              Text(
                'Lancé depuis : ${recit['anciennete']}',
                style: const TextStyle(color: K.faint, fontSize: 9.5),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
