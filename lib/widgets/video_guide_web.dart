import 'dart:ui_web' as ui_web;

import 'package:flutter/material.dart';
import 'package:web/web.dart' as web;

/// Lecteur HTML5 natif : chargé seulement quand la vidéo est sélectionnée.
Widget lecteurVideo(String url, String poster) =>
    _VideoWeb(url: url, poster: poster);

class _VideoWeb extends StatefulWidget {
  const _VideoWeb({required this.url, required this.poster});

  final String url;
  final String poster;

  @override
  State<_VideoWeb> createState() => _VideoWebState();
}

class _VideoWebState extends State<_VideoWeb> {
  late final String _viewType;
  late final web.HTMLVideoElement _video;
  bool _demarre = false;

  @override
  void initState() {
    super.initState();
    _viewType = 'video-${DateTime.now().microsecondsSinceEpoch}';
    _video = web.document.createElement('video') as web.HTMLVideoElement;
    _video
      ..src = widget.url
      ..poster = widget.poster
      ..controls = true
      ..preload = 'none'
      ..playsInline = true;
    _video.setAttribute('playsinline', 'true');
    _video.style
      ..width = '100%'
      ..height = '100%'
      ..objectFit = 'cover'
      ..backgroundColor = '#090D16'
      ..borderRadius = '18px';
    ui_web.platformViewRegistry.registerViewFactory(
      _viewType,
      (int viewId) => _video,
    );
  }

  @override
  void didUpdateWidget(covariant _VideoWeb oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.url != widget.url) {
      _video.src = widget.url;
      _video.poster = widget.poster;
      _video.load();
      _demarre = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: <Widget>[
        HtmlElementView(viewType: _viewType),
        if (!_demarre)
          Positioned.fill(
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () {
                _video.play();
                setState(() => _demarre = true);
              },
              child: Container(
                color: const Color(0x33000000),
                child: const Center(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: Color(0xE6FFFFFF),
                      shape: BoxShape.circle,
                    ),
                    child: Padding(
                      padding: EdgeInsets.all(14),
                      child: Icon(
                        Icons.play_arrow_rounded,
                        color: Color(0xFF0F5C44),
                        size: 38,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
