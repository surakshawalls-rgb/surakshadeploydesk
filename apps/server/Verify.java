import java.util.*;
import java.util.jar.*;
import java.security.*;
class Verify {
 public static void main(String[] args) throws Exception {
  try(var jar=new JarFile(args[0],true)){
   var seen=new HashSet<String>();
   byte[] buf=new byte[65536];
   long left=1073741824L;
   String fingerprint=null;
   for(var e:Collections.list(jar.entries())){
    String name=e.getName();
    if(!seen.add(name)||seen.size()>30000||name.contains("..")||name.startsWith("/")||name.contains("\\")) throw new SecurityException();
    if(e.isDirectory()) continue;
    try(var stream=jar.getInputStream(e)){
     int n;
     while((n=stream.read(buf))!=-1) if((left-=n)<0) throw new SecurityException();
    }
    if(name.matches("(?i)META-INF/(MANIFEST.MF|[^/]+[.](SF|RSA|DSA|EC))"))continue;
    var signers=e.getCodeSigners();
    if(signers==null||signers.length!=1) throw new SecurityException();
    var cert=signers[0].getSignerCertPath().getCertificates().getFirst();
    String current=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()));
    if(fingerprint!=null&&!fingerprint.equals(current))throw new SecurityException();
    fingerprint=current;
   }
   if(fingerprint==null||!seen.contains("base/manifest/AndroidManifest.xml")||!seen.contains("BundleConfig.pb")) throw new SecurityException();
   System.out.print(fingerprint);
  }
 }
}
