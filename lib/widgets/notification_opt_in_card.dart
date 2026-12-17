import 'package:dndnb/services/notification_service.dart';
import 'package:dndnb/utils/theme.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Displays push notification status and an explicit user-gesture opt-in button
/// (required by iOS Safari 16.4+ Home Screen PWAs and recommended on Android Chrome).
class NotificationOptInCard extends ConsumerStatefulWidget {
  /// When true, renders only when action is needed (`notDetermined` or `needsIosInstall`).
  /// When false (e.g. in Profile), always shows the full status card.
  final bool onlyWhenActionNeeded;

  const NotificationOptInCard({
    super.key,
    this.onlyWhenActionNeeded = false,
  });

  @override
  ConsumerState<NotificationOptInCard> createState() =>
      _NotificationOptInCardState();
}

class _NotificationOptInCardState extends ConsumerState<NotificationOptInCard> {
  bool _busy = false;
  bool _dismissed = false;

  Future<void> _onEnablePressed() async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null || _busy) return;

    setState(() => _busy = true);
    final result =
        await NotificationService.instance.requestAndRegister(user.uid);
    ref.invalidate(notificationStatusProvider);

    if (!mounted) return;
    setState(() => _busy = false);

    final (msg, color) = switch (result) {
      NotificationStatus.enabled => (
          '✅ Notifications activées sur cet appareil !',
          DndColors.beerGreen,
        ),
      NotificationStatus.denied => (
          'Notifications bloquées dans les réglages du navigateur.',
          DndColors.beerOrange,
        ),
      NotificationStatus.needsIosInstall => (
          "Installez d'abord l'app sur l'écran d'accueil Safari.",
          DndColors.amber,
        ),
      _ => (
          'Notifications indisponibles sur ce navigateur.',
          DndColors.onSurfaceMuted,
        ),
    };

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(msg),
        backgroundColor: color,
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  Future<void> _onSyncPressed() async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null || _busy) return;

    setState(() => _busy = true);
    final ok = await NotificationService.instance.forceRefreshToken(user.uid);
    ref.invalidate(notificationStatusProvider);
    if (!mounted) return;
    setState(() => _busy = false);

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          ok
              ? '✅ Jeton de notification régénéré pour cet appareil.'
              : '⚠️ Impossible de régénérer le jeton. Vérifie ta connexion et réessaye.',
        ),
        backgroundColor: ok ? DndColors.beerGreen : DndColors.beerOrange,
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (widget.onlyWhenActionNeeded && _dismissed) {
      return const SizedBox.shrink();
    }

    final statusAsync = ref.watch(notificationStatusProvider);

    return statusAsync.when(
      loading: () => const SizedBox.shrink(),
      error: (_, __) => const SizedBox.shrink(),
      data: (status) {
        if (widget.onlyWhenActionNeeded &&
            status != NotificationStatus.notDetermined &&
            status != NotificationStatus.needsIosInstall) {
          return const SizedBox.shrink();
        }

        final (icon, color, title, subtitle, actionLabel, onAction) =
            switch (status) {
          NotificationStatus.enabled => (
              Icons.notifications_active,
              DndColors.beerGreen,
              'Notifications activées',
              'Rappels hebdomadaires et alertes actifs sur cet appareil.',
              'Synchroniser',
              _onSyncPressed,
            ),
          NotificationStatus.notDetermined => (
              Icons.notifications_none,
              DndColors.fire,
              'Activer les notifications',
              'Reçois le rappel hebdomadaire et les alertes de session sur Android et iOS.',
              'Activer',
              _onEnablePressed,
            ),
          NotificationStatus.denied => (
              Icons.notifications_off_outlined,
              DndColors.beerRed,
              'Notifications bloquées',
              'Autorise les notifications pour ce site dans les réglages Chrome ou Safari, puis réessaye.',
              'Réessayer',
              _onEnablePressed,
            ),
          NotificationStatus.needsIosInstall => (
              Icons.ios_share,
              DndColors.amber,
              'Notifications sur iPhone / iPad',
              "Sur iOS, touche Partager ↑ → \"Sur l'écran d'accueil\", puis ouvre l'app depuis son icône pour activer les notifications.",
              null,
              null,
            ),
          NotificationStatus.unsupported => (
              Icons.notifications_paused_outlined,
              DndColors.onSurfaceMuted,
              'Notifications non supportées',
              'Ce navigateur ne supporte pas les notifications push Web.',
              null,
              null,
            ),
        };

        return Padding(
          padding: EdgeInsets.only(
            top: widget.onlyWhenActionNeeded ? DndSpacing.md : 0,
          ),
          child: Card(
            margin: EdgeInsets.zero,
            child: Padding(
            padding: const EdgeInsets.all(DndSpacing.md),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(icon, color: color, size: 24),
                const SizedBox(width: DndSpacing.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: Theme.of(context).textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.bold,
                              color: color,
                            ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        subtitle,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                              color: DndColors.textSecondary,
                            ),
                      ),
                      if (actionLabel != null && onAction != null) ...[
                        const SizedBox(height: DndSpacing.sm),
                        SizedBox(
                          height: 36,
                          child: ElevatedButton.icon(
                            onPressed: _busy ? null : onAction,
                            icon: _busy
                                ? const SizedBox(
                                    width: 14,
                                    height: 14,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Colors.white,
                                    ),
                                  )
                                : Icon(icon, size: 16),
                            label: Text(actionLabel),
                            style: ElevatedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(
                                horizontal: DndSpacing.md,
                              ),
                              textStyle: const TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                if (widget.onlyWhenActionNeeded)
                  IconButton(
                    icon: const Icon(Icons.close, size: 18),
                    tooltip: 'Plus tard',
                    onPressed: () => setState(() => _dismissed = true),
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(),
                  ),
              ],
            ),
          ),
        ),
        );
      },
    );
  }
}
