import 'dart:ui_web' as ui_web;

import 'package:flutter/material.dart';
import 'package:web/web.dart' as web;

import '../core/config.dart';
import '../core/theme.dart';

/// Intègre le lecteur Owncast (diffusion publique) dans un `HtmlElementView`.
Widget lecteurOwncast({Key? key, String? url}) {
  return _OwncastWeb(key: key, url: url ?? AppConfig.owncastUrl);
}

class _OwncastWeb extends StatefulWidget {
  const _OwncastWeb({super.key, required this.url});

  final String url;

  @override
  State<_OwncastWeb> createState() => _OwncastWebState();
}

class _OwncastWebState extends State<_OwncastWeb> {
  late final String _viewType;
  late final web.HTMLIFrameElement _iframe;

  @override
  void initState() {
    super.initState();
    _viewType = 'owncast-${DateTime.now().microsecondsSinceEpoch}';
    _iframe = web.document.createElement('iframe') as web.HTMLIFrameElement;
    // Owncast expose un lecteur vidéo seul sur /embed/video.
    _iframe.src = '${widget.url.replaceAll(RegExp(r'/+$'), '')}/embed/video';
    _iframe.allow = 'autoplay; fullscreen; encrypted-media';
    _iframe.setAttribute('allowfullscreen', 'true');
    _iframe.style
      ..width = '100%'
      ..height = '100%'
      ..border = '0'
      ..setProperty('background-color', '#090D16');
    ui_web.platformViewRegistry.registerViewFactory(
      _viewType,
      (int viewId) => _iframe,
    );
  }

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(16),
      child: ColoredBox(
        color: K.bg,
        child: HtmlElementView(viewType: _viewType),
      ),
    );
  }
}
