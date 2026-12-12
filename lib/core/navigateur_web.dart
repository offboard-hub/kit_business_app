import 'package:web/web.dart' as web;

String cheminNavigateur() => web.window.location.pathname;

Uri uriNavigateur() => Uri.parse(web.window.location.href);
