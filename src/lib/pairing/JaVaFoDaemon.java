import java.io.*;
import java.lang.reflect.*;
import java.net.*;

/**
 * Thin wrapper that keeps a single JVM alive and accepts pairing requests
 * via stdin, avoiding JVM startup overhead per round.
 *
 * Each request gets a fresh classloader to reset JaVaFo's static state
 * between invocations.
 *
 * Protocol (markers are prefixed so the parent can ignore JaVaFo's own
 * stdout chatter — see javafo-engine.ts):
 *   Startup (one line): ##JAVAFO-DAEMON-READY##
 *   Input (one line):   inputPath -p outputPath
 *   Output (one line):  ##JAVAFO-DAEMON-OK## | ##JAVAFO-DAEMON-ERROR## message
 *   Send empty line or "EXIT" to quit.
 */
public class JaVaFoDaemon {
    private static File innerJarTemp;

    public static void main(String[] args) throws Exception {
        if (args.length < 1) {
            System.err.println("Usage: java JaVaFoDaemon <path-to-javafo.jar>");
            System.exit(1);
        }

        String jarPath = args[0];

        // Extract the inner main/main.jar from the one-jar packaging once
        URL jarUrl = new File(jarPath).toURI().toURL();
        URLClassLoader outerLoader = new URLClassLoader(new URL[]{jarUrl}, null);
        URL innerJarUrl = outerLoader.getResource("main/main.jar");
        if (innerJarUrl == null) {
            System.err.println("Cannot find main/main.jar inside " + jarPath);
            System.exit(1);
        }

        innerJarTemp = File.createTempFile("javafo-inner-", ".jar");
        innerJarTemp.deleteOnExit();
        try (InputStream is = innerJarUrl.openStream();
             FileOutputStream fos = new FileOutputStream(innerJarTemp)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) != -1) fos.write(buf, 0, n);
        }
        outerLoader.close();

        // Use unique markers around protocol lines so the parent-side reader
        // can ignore arbitrary chatter that JaVaFo writes to System.out (e.g.
        // diagnostic/progress output during withdrawal-heavy rounds).
        PrintStream out = System.out;
        out.println("##JAVAFO-DAEMON-READY##");
        out.flush();

        BufferedReader in = new BufferedReader(new InputStreamReader(System.in));
        String line;
        while ((line = in.readLine()) != null) {
            line = line.trim();
            if (line.isEmpty() || line.equals("EXIT")) break;

            String[] parts = requestArgs(line);
            try {
                runJaVaFo(parts);
                out.println("##JAVAFO-DAEMON-OK##");
            } catch (InvocationTargetException e) {
                Throwable cause = e.getCause();
                String msg = cause != null ? cause.getMessage() : e.getMessage();
                // Replace newlines so the error fits on one line.
                String safe = (msg != null ? msg : "unknown error").replace("\n", " | ").replace("\r", "");
                out.println("##JAVAFO-DAEMON-ERROR## " + safe);
            } catch (Exception e) {
                String safe = (e.getMessage() == null ? "unknown" : e.getMessage())
                        .replace("\n", " | ").replace("\r", "");
                out.println("##JAVAFO-DAEMON-ERROR## " + safe);
            }
            out.flush();
        }
    }

    /**
     * The JaVaFo arguments of one request line "inputPath -p outputPath".
     * Split at the last " -p ", not at every blank: a temporary directory
     * may contain blanks (a Windows user name such as "Max Mustermann").
     * A line without " -p " is split at blanks as before.
     */
    static String[] requestArgs(String line) {
        int sep = line.lastIndexOf(" -p ");
        if (sep < 0) return line.split("\\s+");
        return new String[]{ line.substring(0, sep).trim(), "-p", line.substring(sep + 4).trim() };
    }

    /** Create a fresh classloader per invocation to reset JaVaFo's static state. */
    private static void runJaVaFo(String[] args) throws Exception {
        URLClassLoader loader = new URLClassLoader(
            new URL[]{innerJarTemp.toURI().toURL()},
            null  // no parent — fully isolated
        );
        try {
            Class<?> cls = loader.loadClass("javafo.pairings2017.JaVaFo");
            Method m = cls.getMethod("main", String[].class);
            m.invoke(null, (Object) args);
        } finally {
            loader.close();
        }
    }
}
