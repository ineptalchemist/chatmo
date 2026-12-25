package space.chatmo.secrets

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * AES-256-GCM secret store backed by a non-exportable Android Keystore key.
 *
 * Each value is stored as a separate app-private file in noBackupFilesDir:
 *   [version: 1][iv length: 1][iv: 12][ciphertext || GCM tag]
 *
 * The entry key name is used as GCM additional authenticated data and hashed
 * for the file name. No plaintext, ciphertext, IV or key material is ever
 * logged or returned to the WebView except the decrypted value requested by
 * the app.
 */
@CapacitorPlugin(name = "ChatmoSecretStore")
class SecretStorePlugin : Plugin() {
    private var store: SecretStore? = null

    override fun load() {
        store = SecretStore(context.applicationContext)
    }

    private fun store(): SecretStore = store ?: SecretStore(context.applicationContext).also { store = it }

    @PluginMethod
    fun get(call: PluginCall) {
        val key = call.getString("key")
        if (key == null || !isValidKeyName(key)) {
            call.reject("Invalid secret key")
            return
        }
        try {
            val value = store().get(key)
            val result = JSObject()
            result.put("value", value ?: JSONObject.NULL)
            call.resolve(result)
        } catch (e: Exception) {
            // Generic message only: never include keys, values or ciphertext.
            call.reject("Secret store entry could not be read")
        }
    }

    @PluginMethod
    fun set(call: PluginCall) {
        val key = call.getString("key")
        val value = call.getString("value")
        if (key == null || !isValidKeyName(key) || value == null) {
            call.reject("Invalid secret store request")
            return
        }
        if (value.toByteArray(Charsets.UTF_8).size > MAX_VALUE_BYTES) {
            call.reject("Secret value is too large")
            return
        }
        try {
            store().set(key, value)
            call.resolve()
        } catch (e: Exception) {
            call.reject("Secret store entry could not be written")
        }
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        val key = call.getString("key")
        if (key == null || !isValidKeyName(key)) {
            call.reject("Invalid secret key")
            return
        }
        try {
            store().remove(key)
            call.resolve()
        } catch (e: Exception) {
            call.reject("Secret store entry could not be removed")
        }
    }

    @PluginMethod
    fun clear(call: PluginCall) {
        try {
            store().clear()
            call.resolve()
        } catch (e: Exception) {
            call.reject("Secret store could not be cleared")
        }
    }

    private fun isValidKeyName(key: String): Boolean {
        if (key.isEmpty() || key.length > MAX_KEY_LENGTH) return false
        return key.all { it.code in 0x21..0x7e }
    }

    companion object {
        private const val MAX_KEY_LENGTH = 256
        private const val MAX_VALUE_BYTES = 512 * 1024
    }
}

internal class SecretStoreException(message: String) : Exception(message)

internal class SecretStore(context: Context) {
    private val context = context
    private val directory = File(context.noBackupFilesDir, SECRET_DIR_NAME)

    @Synchronized
    fun get(key: String): String? {
        val file = entryFile(key)
        if (!file.exists()) return null
        if (file.length() > MAX_ENTRY_BYTES) {
            throw SecretStoreException("Entry too large")
        }
        val bytes = try {
            file.readBytes()
        } catch (e: Exception) {
            throw SecretStoreException("Unable to read entry")
        }
        if (bytes.size < MIN_ENTRY_BYTES || bytes[0].toInt() != FORMAT_VERSION) {
            throw SecretStoreException("Unsupported entry format")
        }
        val ivLength = bytes[1].toInt() and 0xff
        if (ivLength != IV_BYTES) {
            throw SecretStoreException("Unsupported IV length")
        }
        val ivStart = 2
        val ctStart = ivStart + ivLength
        if (bytes.size <= ctStart + GCM_TAG_BYTES - 1) {
            throw SecretStoreException("Truncated entry")
        }
        val keyBytes = try {
            getKey()
        } catch (e: Exception) {
            throw SecretStoreException("Keystore key unavailable")
        }
        return try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(
                Cipher.DECRYPT_MODE,
                keyBytes,
                GCMParameterSpec(GCM_TAG_BITS, bytes, ivStart, ivLength)
            )
            cipher.updateAAD(key.toByteArray(Charsets.UTF_8))
            val plaintext = cipher.doFinal(bytes, ctStart, bytes.size - ctStart)
            String(plaintext, Charsets.UTF_8)
        } catch (e: Exception) {
            throw SecretStoreException("Unable to decrypt entry")
        }
    }

    @Synchronized
    fun set(key: String, value: String) {
        ensureDirectory()
        val keyBytes = try {
            getOrCreateKey()
        } catch (e: Exception) {
            throw SecretStoreException("Keystore key unavailable")
        }
        val payload = try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, keyBytes)
            cipher.updateAAD(key.toByteArray(Charsets.UTF_8))
            val ciphertext = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            val iv = cipher.iv
            if (iv == null || iv.size != IV_BYTES) {
                throw SecretStoreException("Unexpected IV")
            }
            ByteArray(2 + iv.size + ciphertext.size).also { out ->
                out[0] = FORMAT_VERSION.toByte()
                out[1] = iv.size.toByte()
                System.arraycopy(iv, 0, out, 2, iv.size)
                System.arraycopy(ciphertext, 0, out, 2 + iv.size, ciphertext.size)
            }
        } catch (e: SecretStoreException) {
            throw e
        } catch (e: Exception) {
            throw SecretStoreException("Unable to encrypt entry")
        }
        val target = entryFile(key)
        val temp = File(directory, target.name + ".tmp")
        try {
            FileOutputStream(temp).use { stream ->
                stream.write(payload)
                stream.fd.sync()
            }
            try {
                Files.move(
                    temp.toPath(),
                    target.toPath(),
                    StandardCopyOption.REPLACE_EXISTING,
                    StandardCopyOption.ATOMIC_MOVE
                )
            } catch (e: Exception) {
                Files.move(temp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING)
            }
        } catch (e: Exception) {
            temp.delete()
            throw SecretStoreException("Unable to store entry")
        }
    }

    @Synchronized
    fun remove(key: String) {
        val file = entryFile(key)
        try {
            Files.deleteIfExists(file.toPath())
        } catch (e: Exception) {
            throw SecretStoreException("Unable to remove entry")
        }
    }

    @Synchronized
    fun clear() {
        try {
            if (directory.exists()) {
                val entries = directory.listFiles()
                if (entries != null) {
                    for (entry in entries) {
                        if (!entry.delete()) {
                            throw SecretStoreException("Unable to clear secret directory")
                        }
                    }
                }
            }
            val keyStore = keyStore()
            if (keyStore.containsAlias(KEY_ALIAS)) {
                keyStore.deleteEntry(KEY_ALIAS)
            }
        } catch (e: SecretStoreException) {
            throw e
        } catch (e: Exception) {
            throw SecretStoreException("Unable to clear secret store")
        }
    }

    private fun ensureDirectory() {
        if (!directory.exists() && !directory.mkdirs()) {
            throw SecretStoreException("Unable to prepare secret directory")
        }
        if (!directory.isDirectory) {
            throw SecretStoreException("Secret directory unavailable")
        }
    }

    private fun entryFile(key: String): File {
        val digest = MessageDigest.getInstance("SHA-256").digest(key.toByteArray(Charsets.UTF_8))
        val name = Base64.encodeToString(digest, Base64.NO_WRAP or Base64.NO_PADDING or Base64.URL_SAFE)
        return File(directory, "$name.bin")
    }

    private fun keyStore(): KeyStore {
        val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER)
        keyStore.load(null)
        return keyStore
    }

    private fun getKey(): SecretKey {
        val keyStore = keyStore()
        val key = keyStore.getKey(KEY_ALIAS, null)
        if (key !is SecretKey) {
            throw SecretStoreException("Keystore key missing")
        }
        return key
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = keyStore()
        val existing = keyStore.getKey(KEY_ALIAS, null)
        if (existing is SecretKey) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .setUserAuthenticationRequired(false)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    companion object {
        private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
        private const val KEY_ALIAS = "space.chatmo.secret-store.v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val SECRET_DIR_NAME = "chatmo-secrets"
        private const val FORMAT_VERSION = 1
        private const val IV_BYTES = 12
        private const val GCM_TAG_BITS = 128
        private const val GCM_TAG_BYTES = 16
        private const val MIN_ENTRY_BYTES = 2 + IV_BYTES + GCM_TAG_BYTES
        private const val MAX_ENTRY_BYTES = 1024 * 1024
    }
}
