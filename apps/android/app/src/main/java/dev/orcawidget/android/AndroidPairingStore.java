package dev.orcawidget.android;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class AndroidPairingStore {
    private static final String CREDENTIAL = "credential";
    private static final int MAX_CODE_LENGTH = 16_384;
    private final SharedPreferences settings;
    private final String keyAlias;

    AndroidPairingStore(Context context) {
        this(context, "orca_pairing", "orca-runtime-pairing");
    }

    AndroidPairingStore(Context context, String preferences, String keyAlias) {
        settings = context.getSharedPreferences(preferences, Context.MODE_PRIVATE);
        this.keyAlias = keyAlias;
    }

    boolean hasCredential() {
        return settings.contains(CREDENTIAL);
    }

    String load() throws GeneralSecurityException, IOException {
        String value = settings.getString(CREDENTIAL, null);
        if (value == null || value.length() > 32_768) return null;
        String[] encoded = value.split("\\.", 2);
        if (encoded.length != 2) return null;
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(false),
                new GCMParameterSpec(128, Base64.decode(encoded[0], Base64.DEFAULT)));
        byte[] bytes = cipher.doFinal(Base64.decode(encoded[1], Base64.DEFAULT));
        return new String(bytes, StandardCharsets.UTF_8);
    }

    boolean save(String code) throws GeneralSecurityException, IOException {
        if (code.isEmpty() || code.length() > MAX_CODE_LENGTH) return false;
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        byte[] ciphertext = cipher.doFinal(code.getBytes(StandardCharsets.UTF_8));
        String encoded = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)
                + "." + Base64.encodeToString(ciphertext, Base64.NO_WRAP);
        return settings.edit().putString(CREDENTIAL, encoded).commit();
    }

    boolean clear() {
        return settings.edit().remove(CREDENTIAL).commit();
    }

    private SecretKey key(boolean create) throws GeneralSecurityException, IOException {
        KeyStore keystore = KeyStore.getInstance("AndroidKeyStore");
        keystore.load(null);
        if (keystore.getKey(keyAlias, null) instanceof SecretKey key) return key;
        if (!create) throw new GeneralSecurityException("The pairing key is missing.");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(keyAlias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }
}
