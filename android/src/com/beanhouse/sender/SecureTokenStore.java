package com.beanhouse.sender;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Encrypted persistence for the Samsung remote pairing {host, duid, token, clientName}
 * (reliability-security.md §7): AES-GCM under a key that never leaves AndroidKeyStore (API 23+,
 * matches minSdk), ciphertext+IV in private SharedPreferences. androidx EncryptedSharedPreferences
 * is unavailable to the legacy dx/android-23 build, so this is the zero-dependency equivalent.
 * The token value itself is NEVER logged (StructuredLogPolicy rule). clientName is persisted
 * because the TV keys its grant to the exact name string — changing it re-triggers the Allow
 * dialog (tv-control-protocol.md §3.2).
 */
final class SecureTokenStore {
    private static final String KEY_ALIAS="beanhouse.tv.remote";
    private static final String PREFS="tv_remote_pairing";
    private static final String PREF_BLOB="pairing_blob";
    private static final String PREF_IV="pairing_iv";
    private static final int GCM_TAG_BITS=128;
    private final SharedPreferences preferences;
    private final Object lock=new Object();
    private boolean loaded;
    private String host,duid,token,clientName;

    SecureTokenStore(Context context){preferences=context.getApplicationContext().getSharedPreferences(PREFS,Context.MODE_PRIVATE);}

    String token(){synchronized(lock){loadLocked();return token;}}
    String host(){synchronized(lock){loadLocked();return host;}}
    String duid(){synchronized(lock){loadLocked();return duid;}}
    String clientName(){synchronized(lock){loadLocked();return clientName==null?TvRemoteProtocol.CLIENT_NAME_DEFAULT:clientName;}}
    boolean isPaired(){String current=token();return current!=null&&current.length()>0;}

    /** Persist a fresh grant (called when ms.channel.connect delivers a token). */
    void save(String newHost,String newDuid,String newToken,String newClientName){
        synchronized(lock){
            loadLocked();
            host=newHost;duid=newDuid;token=newToken;clientName=newClientName;
            persistLocked();
        }
        LogStore.i("tvpair","pairing_saved",null,"host="+newHost+" duid="+String.valueOf(newDuid)+" hasToken="+(newToken!=null&&newToken.length()>0));
    }

    /** The TV revoked/denied the token (ms.channel.unauthorized): drop it but keep host/duid/clientName so re-pairing reuses the same name. */
    void clearToken(){
        synchronized(lock){loadLocked();token=null;persistLocked();}
        LogStore.i("tvpair","token_cleared",null,"Re-pair required on next token-gated action");
    }

    /** Full forget + re-pair path (Settings): wipe everything, including the ciphertext. */
    void forget(){
        synchronized(lock){
            host=duid=token=clientName=null;loaded=true;
            preferences.edit().remove(PREF_BLOB).remove(PREF_IV).apply();
        }
        LogStore.i("tvpair","pairing_forgotten",null,"Stored TV pairing wiped");
    }

    private void loadLocked(){
        if(loaded)return;
        loaded=true;
        String blob=preferences.getString(PREF_BLOB,null),iv=preferences.getString(PREF_IV,null);
        if(blob==null||iv==null)return;
        try{
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(GCM_TAG_BITS,Base64.decode(iv,Base64.NO_WRAP)));
            JSONObject json=new JSONObject(new String(cipher.doFinal(Base64.decode(blob,Base64.NO_WRAP)),"UTF-8"));
            host=emptyToNull(json.optString("host",""));
            duid=emptyToNull(json.optString("duid",""));
            token=emptyToNull(json.optString("token",""));
            clientName=emptyToNull(json.optString("clientName",""));
        }catch(Exception error){
            // Keystore key rotated/lost (device restore, factory paths) → the blob is dead. Treat as unpaired; re-pair is one Allow away.
            LogStore.w("tvpair","pairing_blob_unreadable",null,"Stored TV pairing undecryptable; treating as unpaired errorType="+error.getClass().getSimpleName());
            host=duid=token=clientName=null;
        }
    }

    private void persistLocked(){
        try{
            JSONObject json=new JSONObject();
            if(host!=null)json.put("host",host);
            if(duid!=null)json.put("duid",duid);
            if(token!=null)json.put("token",token);
            if(clientName!=null)json.put("clientName",clientName);
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key(true));
            byte[] ciphertext=cipher.doFinal(json.toString().getBytes("UTF-8"));
            preferences.edit()
                .putString(PREF_BLOB,Base64.encodeToString(ciphertext,Base64.NO_WRAP))
                .putString(PREF_IV,Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP))
                .apply();
        }catch(Exception error){
            LogStore.e("tvpair","pairing_persist_failed",null,"Could not persist TV pairing; it will not survive this process",error);
        }
    }

    private SecretKey key(boolean createIfMissing)throws Exception{
        KeyStore keyStore=KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        KeyStore.Entry entry=keyStore.getEntry(KEY_ALIAS,null);
        if(entry instanceof KeyStore.SecretKeyEntry)return((KeyStore.SecretKeyEntry)entry).getSecretKey();
        if(!createIfMissing)throw new IllegalStateException("No TV pairing key in AndroidKeyStore");
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return generator.generateKey();
    }

    private static String emptyToNull(String value){return value==null||value.length()==0?null:value;}
}
