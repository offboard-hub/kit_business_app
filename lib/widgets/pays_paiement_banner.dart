import 'package:flutter/material.dart';

import '../core/app_state.dart';
import '../core/pricing.dart';
import '../core/theme.dart';

/// Bandeau permanent : pays détecté/choisi + devise + moyen de paiement.
/// Visible sur toutes les pages via [AppHeader].
class PaysPaiementBanner extends StatelessWidget {
  const PaysPaiementBanner({super.key});

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder(
      valueListenable: CountryStore.pays,
      builder: (context, pays, _) {
        final fournisseur = pays.sasPay ? 'SasPay' : 'YouCan Pay';
        final devise = pays.sasPay ? pays.devise : Prix.deviseYoucanProduit(pays);
        return Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
          decoration: BoxDecoration(
            color: K.surfaceAlt.withValues(alpha: 0.55),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: K.border.withValues(alpha: 0.9)),
          ),
          child: Wrap(
            alignment: WrapAlignment.center,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 8,
            runSpacing: 4,
            children: <Widget>[
              Text(
                '${pays.drapeau} ${pays.nom}',
                style: const TextStyle(
                  color: K.text,
                  fontSize: 10.5,
                  fontWeight: FontWeight.w800,
                ),
              ),
              Text(
                '· Prix en ${pays.devise}',
                style: const TextStyle(color: K.muted, fontSize: 10),
              ),
              const Text('·', style: TextStyle(color: K.faint, fontSize: 10)),
              Icon(
                pays.sasPay
                    ? Icons.phone_android_rounded
                    : Icons.credit_card_rounded,
                size: 13,
                color: K.orSoft,
              ),
              Text(
                '$fournisseur · $devise',
                style: const TextStyle(
                  color: K.orSoft,
                  fontSize: 10,
                  fontWeight: FontWeight.w700,
                ),
              ),
              if (!pays.sasPay && devise != pays.devise)
                Text(
                  '(débit $devise)',
                  style: const TextStyle(color: K.faint, fontSize: 9),
                ),
            ],
          ),
        );
      },
    );
  }
}
