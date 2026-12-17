import 'package:dndnb/services/notification_service.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_database/firebase_database.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Provides the current Firebase Auth user as a stream
final authStateProvider = StreamProvider<User?>((ref) {
  return FirebaseAuth.instance.authStateChanges();
});

/// Provides admin status for the current user
final isAdminProvider = FutureProvider<bool>((ref) async {
  final authState = ref.watch(authStateProvider);
  return authState.when(
    data: (user) async {
      if (user == null) return false;
      return await AuthService().isUserAdmin(user.uid);
    },
    loading: () => false,
    error: (_, __) => false,
  );
});

class AuthService {
  final FirebaseAuth _auth = FirebaseAuth.instance;
  final FirebaseDatabase _db = FirebaseDatabase.instance;

  // Inscription
  Future<User?> register(
    String email,
    String password,
    String displayName,
  ) async {
    try {
      UserCredential result = await _auth.createUserWithEmailAndPassword(
        email: email,
        password: password,
      );

      User? user = result.user;
      await user?.updateDisplayName(displayName);

      if (user != null) {
        await _db.ref("users/${user.uid}").set({
          "email": user.email,
          "isAdmin": false,
          "displayName": displayName,
        });
      }

      return user;
    } on FirebaseAuthException catch (e) {
      throw AuthException.fromFirebase(e);
    } catch (e) {
      throw AuthException("Erreur d'inscription : $e");
    }
  }

  Future setDisplayName(User user, String displayName) async {
    _db.ref("users/${user.uid}").update({"displayName": displayName});
  }

  // Connexion
  Future<User?> login(String email, String password) async {
    try {
      UserCredential result = await _auth.signInWithEmailAndPassword(
        email: email,
        password: password,
      );
      return result.user;
    } on FirebaseAuthException catch (e) {
      throw AuthException.fromFirebase(e);
    } catch (e) {
      throw AuthException("Erreur de connexion : $e");
    }
  }

  Future<bool> isUserAdmin(String uid) async {
    final db = FirebaseDatabase.instance;
    final snapshot = await db.ref("users/$uid/isAdmin").get();

    if (snapshot.exists) {
      return snapshot.value == true;
    }
    return false;
  }

  Future<void> logout() async {
    await _auth.signOut();
  }

  User? get currentUser => _auth.currentUser;

  /// Sync FCM token for push notifications if already authorized
  Future<void> registerToken(String userId) async {
    await NotificationService.instance.syncTokenIfAuthorized(userId);
  }

  /// Refresh token if it changed (only when permission is already granted)
  Future<void> refreshTokenIfNeeded(String userId) async {
    await NotificationService.instance.syncTokenIfAuthorized(userId);
  }
}

/// Custom exception for auth errors with user-friendly messages
class AuthException implements Exception {
  final String message;

  AuthException(this.message);

  factory AuthException.fromFirebase(FirebaseAuthException e) {
    switch (e.code) {
      case 'user-not-found':
        return AuthException("Aucun compte trouvé avec cet email.");
      case 'wrong-password':
        return AuthException("Mot de passe incorrect.");
      case 'invalid-email':
        return AuthException("Adresse email invalide.");
      case 'user-disabled':
        return AuthException("Ce compte a été désactivé.");
      case 'email-already-in-use':
        return AuthException("Cet email est déjà utilisé.");
      case 'weak-password':
        return AuthException("Le mot de passe est trop faible (6 caractères minimum).");
      case 'too-many-requests':
        return AuthException("Trop de tentatives. Réessayez plus tard.");
      case 'network-request-failed':
        return AuthException("Erreur réseau. Vérifiez votre connexion.");
      default:
        return AuthException("Erreur d'authentification : ${e.message}");
    }
  }

  @override
  String toString() => message;
}
