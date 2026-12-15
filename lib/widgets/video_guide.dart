import 'package:flutter/material.dart';

import '../core/theme.dart';
import 'video_guide_web_stub.dart'
    if (dart.library.html) 'video_guide_web.dart'
    as impl;

/// Section Â« Vidéos explicatives Â» : cartes animées, lecture Ã  la demande
/// (aucune vidéo n'est chargée avant le clic → pas d'impact sur la latence).
class VideoGuide extends StatefulWidget {
  const VideoGuide({super.key});

  @override
  State<VideoGuide> createState() => _VideoGuideState();
}

class _VideoGuideState extends State<VideoGuide> {
  int _selection = 0;

  static const _videos = <_VideoItem>[
    _VideoItem(
      titre: 'e-booklive \u2014 la visite guid\u00e9e',
      sousTitre: 'La Boutique, Awa IA, le Studio Live',
      url: 'videos/presentation-ebooklive.mp4',
      poster: 'videos/poster-presentation.jpg',
      duree: '0:50',
      tag: 'PR\u00c9SENTATION',
    ),
    _VideoItem(
      titre: 'Découvrir e-booklive en 30 secondes',
      sousTitre: 'La Boutique, les kits métiers et le Studio Live',
      url: 'videos/decouvrir-ebooklive.mp4',
      poster: 'videos/poster-decouvrir.jpg',
      duree: '0:30',
      tag: 'DÉCOUVRIR',
    ),
    _VideoItem(
      titre: 'Commander et recevoir son kit',
      sousTitre: 'Paiement, livraison et accès Ã  votre espace',
      url: 'videos/commander-et-recevoir.mp4',
      poster: 'videos/poster-commander.jpg',
      duree: '0:30',
      tag: 'COMMANDER',
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final actif = _videos[_selection];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Row(
          children: <Widget>[
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
              decoration: BoxDecoration(
                color: K.emeraude.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: K.emeraude.withValues(alpha: 0.35)),
              ),
              child: const Text(
                'VIDÉOS EXPLICATIVES',
                style: TextStyle(
                  color: K.emeraudeDeep,
                  fontSize: 9,
                  fontWeight: FontWeight.w900,
                  letterSpacing: 1.2,
                ),
              ),
            ),
            const SizedBox(width: 10),
            const Expanded(
              child: Text(
                'Regardez avant de commander — la visite guidée et les essentiels en 50 secondes.',
                style: TextStyle(color: K.muted, fontSize: 12.5),
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        LayoutBuilder(
          builder: (context, contraintes) {
            final large = contraintes.maxWidth > 720;
            final lecteur = ClipRRect(
              borderRadius: BorderRadius.circular(18),
              child: AspectRatio(
                aspectRatio: 16 / 9,
                child: _VideoPlayer(
                  key: ValueKey<String>(actif.url),
                  url: actif.url,
                  poster: actif.poster,
                ),
              ),
            );
            final liste = Column(
              children: <Widget>[
                for (var i = 0; i < _videos.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: _VideoCard(
                      video: _videos[i],
                      actif: i == _selection,
                      onTap: () => setState(() => _selection = i),
                    ),
                  ),
              ],
            );
            if (large) {
              return Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(flex: 7, child: lecteur),
                  const SizedBox(width: 16),
                  Expanded(flex: 4, child: liste),
                ],
              );
            }
            return Column(
              children: <Widget>[lecteur, const SizedBox(height: 12), liste],
            );
          },
        ),
      ],
    );
  }
}

class _VideoItem {
  const _VideoItem({
    required this.titre,
    required this.sousTitre,
    required this.url,
    required this.poster,
    required this.duree,
    required this.tag,
  });

  final String titre;
  final String sousTitre;
  final String url;
  final String poster;
  final String duree;
  final String tag;
}

class _VideoCard extends StatefulWidget {
  const _VideoCard({
    required this.video,
    required this.actif,
    required this.onTap,
  });

  final _VideoItem video;
  final bool actif;
  final VoidCallback onTap;

  @override
  State<_VideoCard> createState() => _VideoCardState();
}

class _VideoCardState extends State<_VideoCard> {
  bool _survol = false;

  @override
  Widget build(BuildContext context) {
    return MouseRegion(
      onEnter: (_) => setState(() => _survol = true),
      onExit: (_) => setState(() => _survol = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          curve: Curves.easeOut,
          transform: Matrix4.translationValues(_survol ? 3 : 0, 0, 0),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: widget.actif ? K.surface : K.surface.withValues(alpha: 0.72),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: widget.actif ? K.emeraude : K.border,
              width: widget.actif ? 1.4 : 1,
            ),
            boxShadow: <BoxShadow>[
              if (_survol || widget.actif)
                BoxShadow(
                  color: K.emeraude.withValues(alpha: 0.12),
                  blurRadius: 18,
                  offset: const Offset(0, 8),
                ),
            ],
          ),
          child: Row(
            children: <Widget>[
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: SizedBox(
                  width: 88,
                  height: 56,
                  child: Stack(
                    fit: StackFit.expand,
                    children: <Widget>[
                      Image.network(
                        widget.video.poster,
                        fit: BoxFit.cover,
                        errorBuilder: (context, error, stack) => Container(
                          color: K.surfaceAlt,
                          child: const Icon(
                            Icons.play_circle_fill_rounded,
                            color: K.or,
                            size: 28,
                          ),
                        ),
                      ),
                      const Center(
                        child: Icon(
                          Icons.play_circle_fill_rounded,
                          color: Colors.white,
                          size: 26,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      widget.video.tag,
                      style: const TextStyle(
                        color: K.or,
                        fontSize: 8,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 1.1,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      widget.video.titre,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: K.text,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w800,
                        height: 1.25,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      '${widget.video.duree} · ${widget.video.sousTitre}',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: K.muted,
                        fontSize: 9.5,
                        height: 1.35,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Lecteur natif HTML5 sur le web, simple bouton ailleurs.
class _VideoPlayer extends StatelessWidget {
  const _VideoPlayer({super.key, required this.url, required this.poster});

  final String url;
  final String poster;

  @override
  Widget build(BuildContext context) => lecteurVideo(url, poster);
}

Widget lecteurVideo(String url, String poster) =>
    impl.lecteurVideo(url, poster);
