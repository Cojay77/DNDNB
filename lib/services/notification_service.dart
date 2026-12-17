import 'dart:math';

import 'package:dndnb/utils/platform_utils.dart';
import 'package:firebase_database/firebase_database.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Push notification permission & capability status for the current device.
enum NotificationStatus {
  enabled,
  notDetermined,
  denied,
  needsIosInstall,
  unsupported,
}

/// Riverpod provider exposing the current notification status for the device.
final notificationStatusProvider =
    FutureProvider<NotificationStatus>((ref) async {
  return NotificationService.instance.getStatus();
});

/// Handles push notification permissions and multi-device FCM token registration
/// for both Android Chrome PWA and iOS Safari (16.4+) Home Screen PWA.
class NotificationService {
  NotificationService._();
  static final NotificationService instance = NotificationService._();

  static const String _deviceIdPrefKey = 'dndnb_notification_device_id';
  final FirebaseDatabase _db = FirebaseDatabase.instance;

  Future<bool> _isMessagingSupported() async {
    try {
      return await FirebaseMessaging.instance.isSupported();
    } catch (_) {
      return false;
    }
  }

  String _platformLabel() {
    if (kIsWeb) {
      if (isIOSBrowser()) return isAppInstalled() ? 'ios_pwa' : 'ios_web';
      return isAppInstalled() ? 'android_pwa' : 'web';
    }
    switch (defaultTargetPlatform) {
      case TargetPlatform.android:
        return 'android';
      case TargetPlatform.iOS:
        return 'ios';
      default:
        return 'other';
    }
  }

  Future<String> _getOrCreateDeviceId() async {
    final prefs = await SharedPreferences.getInstance();
    final existing = prefs.getString(_deviceIdPrefKey);
    if (existing != null && existing.isNotEmpty) {
      return existing;
    }
    final rng = Random.secure();
    final suffix = List.generate(
      12,
      (_) => rng.nextInt(16).toRadixString(16),
    ).join();
    final id = '${_platformLabel()}_$suffix';
    await prefs.setString(_deviceIdPrefKey, id);
    return id;
  }

  Future<String?> _getFcmToken() async {
    if (kIsWeb) {
      // VAPID_KEY is injected at build time via:
      //   flutter build web --dart-define=VAPID_KEY=<your_key>
      const vapidKey = String.fromEnvironment('VAPID_KEY');
      if (vapidKey.isEmpty) {
        debugPrint('⚠️ VAPID_KEY non défini, impossible de récupérer le token Web.');
        return null;
      }
      return FirebaseMessaging.instance.getToken(vapidKey: vapidKey);
    }
    return FirebaseMessaging.instance.getToken();
  }

  /// Checks current notification capability and permission without prompting.
  Future<NotificationStatus> getStatus() async {
    if (kIsWeb && isIOSBrowser() && !isAppInstalled()) {
      return NotificationStatus.needsIosInstall;
    }
    if (!await _isMessagingSupported()) {
      return NotificationStatus.unsupported;
    }
    try {
      final settings =
          await FirebaseMessaging.instance.getNotificationSettings();
      switch (settings.authorizationStatus) {
        case AuthorizationStatus.authorized:
        case AuthorizationStatus.provisional:
          return NotificationStatus.enabled;
        case AuthorizationStatus.denied:
          return NotificationStatus.denied;
        case AuthorizationStatus.notDetermined:
          return NotificationStatus.notDetermined;
      }
    } catch (e) {
      debugPrint('⚠️ Impossible de lire les paramètres de notification : $e');
      return NotificationStatus.unsupported;
    }
  }

  /// Requests permission (must be invoked from a user tap on iOS/Chrome)
  /// and registers this device's FCM token if granted.
  Future<NotificationStatus> requestAndRegister(String userId) async {
    if (kIsWeb && isIOSBrowser() && !isAppInstalled()) {
      return NotificationStatus.needsIosInstall;
    }
    if (!await _isMessagingSupported()) {
      return NotificationStatus.unsupported;
    }

    try {
      final settings = await FirebaseMessaging.instance.requestPermission(
        alert: true,
        badge: true,
        sound: true,
      );

      final granted =
          settings.authorizationStatus == AuthorizationStatus.authorized ||
              settings.authorizationStatus == AuthorizationStatus.provisional;

      if (!granted) {
        return settings.authorizationStatus == AuthorizationStatus.denied
            ? NotificationStatus.denied
            : NotificationStatus.notDetermined;
      }

      final token = await _getFcmToken();
      if (token != null && token.isNotEmpty) {
        await saveToken(userId, token);
      }
      return NotificationStatus.enabled;
    } catch (e) {
      debugPrint('❌ Erreur activation notifications : $e');
      return await getStatus();
    }
  }

  Future<void> _deleteCachedTokenSafely() async {
    try {
      await FirebaseMessaging.instance.deleteToken();
    } catch (e) {
      debugPrint('⚠️ Impossible de supprimer le token en cache : $e');
    }
  }

  Future<String?> _getFcmTokenWithRetry() async {
    try {
      return await _getFcmToken();
    } catch (e) {
      debugPrint('⚠️ Premier essai getToken échoué, nouvelle tentative : $e');
      await Future.delayed(const Duration(milliseconds: 350));
      return _getFcmToken();
    }
  }

  /// Refreshes this device's token silently only if permission is already granted.
  /// Only clears the browser's cached token when the server has completely
  /// pruned `webTokens/<userId>`, avoiding unnecessary `deleteToken()` races
  /// when migrating legacy strings or adding a new device.
  Future<void> syncTokenIfAuthorized(String userId) async {
    try {
      final status = await getStatus();
      if (status != NotificationStatus.enabled) return;

      final existing = await _db.ref('webTokens/$userId').get();
      if (!existing.exists) {
        await _deleteCachedTokenSafely();
        await Future.delayed(const Duration(milliseconds: 300));
      }

      final token = await _getFcmTokenWithRetry();
      if (token == null || token.isEmpty) return;

      await saveToken(userId, token);
    } catch (e) {
      debugPrint('❌ Erreur sync token : $e');
    }
  }

  /// Forces a fresh FCM token mint (`deleteToken` + `getToken`) when the user
  /// explicitly taps "Synchroniser" in their profile. Returns `true` if a token
  /// was saved.
  Future<bool> forceRefreshToken(String userId) async {
    final status = await getStatus();
    if (status != NotificationStatus.enabled) return false;

    try {
      await _deleteCachedTokenSafely();
      await Future.delayed(const Duration(milliseconds: 300));
      final token = await _getFcmTokenWithRetry();
      if (token != null && token.isNotEmpty) {
        await saveToken(userId, token);
        return true;
      }
      return false;
    } catch (e) {
      debugPrint('❌ Erreur régénération token : $e');
      return false;
    }
  }

  /// Persists [token] under `webTokens/<userId>/<deviceId>`, preserving other
  /// devices and transparently migrating any legacy single-string entry.
  Future<void> saveToken(String userId, String token) async {
    final deviceId = await _getOrCreateDeviceId();
    final userTokensRef = _db.ref('webTokens/$userId');
    final existing = await userTokensRef.get();

    final entry = <String, dynamic>{
      'token': token,
      'platform': _platformLabel(),
      'updatedAt': DateTime.now().toIso8601String(),
    };

    if (existing.exists && existing.value is Map) {
      final map = existing.value as Map;
      final current = map[deviceId];
      if (current is Map && current['token'] == token) {
        return;
      }
      await userTokensRef.child(deviceId).set(entry);
    } else {
      // Fresh entry or legacy single-string value: write multi-device map
      await userTokensRef.set({deviceId: entry});
    }
    debugPrint('✅ Token enregistré ($deviceId)');
  }
}

/// Legacy wrappers kept for backwards compatibility.
Future<void> registerWebToken(String userId) async {
  await NotificationService.instance.syncTokenIfAuthorized(userId);
}

Future<void> registerWebTokenOnApp(String userId) async {
  await NotificationService.instance.syncTokenIfAuthorized(userId);
}
