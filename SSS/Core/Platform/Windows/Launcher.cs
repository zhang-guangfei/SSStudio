// Windows .NET Framework 4.x / C# 5. Assets and saved cards live next to the executable.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("charaAuto")]
[assembly: AssemblyProduct("charaAuto")]
[assembly: AssemblyVersion("1.0.0.0")]

internal static partial class Launcher
{
    private const int MaxPng = 8 * 1024 * 1024;
    private const string Manifest = "assets/manifest.json";
    private const string Entry = "app/index.html";
    private const string Cards = "UserData/chara/female";

    private static readonly string BaseDir = AppDomain.CurrentDomain.BaseDirectory;
    private static readonly Encoding Utf8 = new UTF8Encoding(false);
    private static readonly byte[] Signature = { 137, 80, 78, 71, 13, 10, 26, 10 };
    private static readonly object CardLock = new object();
    private static readonly HashSet<string> Files = new HashSet<string>(StringComparer.Ordinal);
    private static HttpListener Server;
    private static byte[] manifestBytes;
    private static string origin;
    private static bool cli;

    public sealed class Library
    {
        public string format { get; set; }
        public int version { get; set; }
        public Asset[] files { get; set; }
    }

    public sealed class Asset
    {
        public string path { get; set; }
        public long? bytes { get; set; }
        public string sha256 { get; set; }
    }

    private sealed class RequestError : Exception
    {
        public readonly int Status;
        public RequestError(int status, string text) : base(text) { Status = status; }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        bool headless = Array.IndexOf(args, "--headless") >= 0;
        bool verify = Array.IndexOf(args, "--verify") >= 0;
        cli = headless || verify;
        try
        {
            if (cli) {
                Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), Utf8) { AutoFlush = true });
                Console.SetError(new StreamWriter(Console.OpenStandardError(), Utf8) { AutoFlush = true });
            }
            int port = 17930;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--headless" || args[i] == "--verify") continue;
                if (args[i] != "--port" || ++i >= args.Length ||
                    !Int32.TryParse(args[i], out port) || port < 0 || port > 65535)
                    throw new ArgumentException("用法：charaAuto.exe [--headless] [--port 0-65535] [--verify]");
            }
            Verify();
            InitializeLibrary(verify);
            if (verify) {
                Console.WriteLine("VERIFIED " + Files.Count.ToString(CultureInfo.InvariantCulture));
                Console.WriteLine("ASSETS " + Records.Count + " / REVISIONS " + Versions.Count + " / ISSUES " + Issues.Count);
                foreach(string issue in Issues) Console.WriteLine(issue);
                return Issues.Count==0 ? 0 : 2;
            }
            Start(port);
            if (headless) {
                Console.WriteLine("READY " + origin + "/");
                Console.Out.Flush();
                Serve();
            } else {
                var worker = new Thread(Serve) { IsBackground = true };
                worker.Start();
                Tray();
            }
            return 0;
        }
        catch (Exception ex)
        {
            string message = "charaAuto 启动失败。\r\n" + ex.Message;
            if (cli) Console.Error.WriteLine(message);
            else MessageBox.Show(message, "charaAuto", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        finally { if (Server != null) Server.Close(); }
    }

    // Relative paths are constructed solely from verified manifest entries and generated card IDs.
    // Reject links/junctions, including any existing ancestor under the application directory.
    private static string Local(string relative)
    {
        if (String.IsNullOrEmpty(relative) || relative.IndexOf('\\') >= 0)
            throw new InvalidDataException("无效路径。");
        string full = BaseDir;
        foreach (string segment in relative.Split('/'))
        {
            if (segment.Length == 0 || segment.EndsWith(".", StringComparison.Ordinal) ||
                segment.EndsWith(" ", StringComparison.Ordinal) ||
                segment.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
                throw new InvalidDataException("无效路径：" + relative);
            full = Path.Combine(full, segment);
            try {
                if ((File.GetAttributes(full) & FileAttributes.ReparsePoint) != 0)
                    throw new InvalidDataException("目录或文件包含链接：" + relative);
            } catch (FileNotFoundException) { }
              catch (DirectoryNotFoundException) { }
        }
        return full;
    }

    private static void Verify()
    {
        string file = Local(Manifest);
        if (!File.Exists(file)) throw new InvalidDataException("缺少 " + Manifest + "。请完整解压安装包。");
        manifestBytes = File.ReadAllBytes(file);
        Library library;
        try {
            var parser = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024 };
            library = parser.Deserialize<Library>(Utf8.GetString(manifestBytes).TrimStart('\uFEFF'));
        } catch (Exception ex) {
            throw new InvalidDataException(Manifest + " 无法解析。", ex);
        }
        if (library == null || library.format != "charaAuto.Library" || library.version != 1 || library.files == null)
            throw new InvalidDataException(Manifest + " 格式或版本不正确。");
        using (var sha = SHA256.Create())
        {
            foreach (var item in library.files)
            {
                if (item == null || String.IsNullOrEmpty(item.path) || item.path == Manifest ||
                    !(item.path.StartsWith("app/", StringComparison.Ordinal) ||
                      item.path.StartsWith("assets/", StringComparison.Ordinal)) || !Files.Add(item.path))
                    throw new InvalidDataException(Manifest + " 存在重复或无效条目。");
                string path = Local(item.path);
                if (!File.Exists(path)) throw new InvalidDataException("缺少文件：" + item.path);
                using (var stream = File.OpenRead(path))
                {
                    if (stream.Length != item.bytes) throw new InvalidDataException("文件长度不正确：" + item.path);
                    string hash = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
                    if (item.sha256 != hash) throw new InvalidDataException("文件 SHA-256 校验失败：" + item.path);
                }
            }
        }
        if (!Files.Contains(Entry)) throw new InvalidDataException("清单缺少 " + Entry);
    }

    private static int FreePort()
    {
        var probe = new TcpListener(IPAddress.Loopback, 0);
        try {
            probe.Start();
            return ((IPEndPoint)probe.LocalEndpoint).Port;
        } finally { probe.Stop(); }
    }

    private static void Start(int requested)
    {
        for (int attempt = 0; ; attempt++)
        {
            int port = attempt == 0 && requested != 0 ? requested : FreePort();
            origin = "http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture);
            Server = new HttpListener();
            Server.Prefixes.Add(origin + "/");
            try {
                Server.Start();
                return;
            } catch (HttpListenerException) {
                if (attempt >= 7) throw;
                // Framework 4 closes a listener after a failed Start().
                Server.Close();
            }
        }
    }

    private static void OpenPage()
    {
        try { Process.Start(new ProcessStartInfo(origin + "/") { UseShellExecute = true }); }
        catch (Exception) {
            MessageBox.Show("请在浏览器打开 " + origin + "/", "charaAuto");
        }
    }

    private static void Tray()
    {
        Application.EnableVisualStyles();
        using (var menu = new ContextMenuStrip())
        using (var icon = new NotifyIcon())
        {
            menu.Items.Add("打开 charaAuto", null, delegate { OpenPage(); });
            menu.Items.Add("复制本地地址", null, delegate {
                try { Clipboard.SetText(origin + "/"); }
                catch (Exception) { MessageBox.Show(origin + "/", "charaAuto"); }
            });
            menu.Items.Add("退出", null, delegate { Application.ExitThread(); });
            icon.Text = "charaAuto  " + origin;
            icon.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application;
            icon.ContextMenuStrip = menu;
            icon.DoubleClick += delegate { OpenPage(); };
            icon.Visible = true;
            try {
                OpenPage();
                icon.ShowBalloonTip(4000, "charaAuto 已启动", "双击托盘图标重新打开，右键可退出。", ToolTipIcon.Info);
                Application.Run();
            } finally { icon.Visible = false; }
        }
    }

    private static void Serve()
    {
        while (Server.IsListening) {
            try {
                HttpListenerContext context = Server.GetContext();
                ThreadPool.QueueUserWorkItem(delegate { Handle(context); });
            } catch (ObjectDisposedException) { break; }
              catch (HttpListenerException) { if (!Server.IsListening) break; }
        }
    }

    private static void Handle(HttpListenerContext ctx)
    {
        var resp = ctx.Response;
        try {
            resp.Headers["X-Content-Type-Options"] = "nosniff";
            resp.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
            resp.Headers["X-Frame-Options"] = "DENY";
            resp.Headers["Cache-Control"] = "no-store";
            Route(ctx.Request,resp);
        }
        catch (RequestError ex) { Error(resp,ex.Status,ex.Message); }
        catch (FileNotFoundException) { Error(resp,404,"找不到文件。"); }
        catch (DirectoryNotFoundException) { Error(resp,404,"找不到目录。"); }
        catch (InvalidDataException) { Error(resp,403,"无法访问此路径。"); }
        catch (UnauthorizedAccessException) { Error(resp,403,"请将 charaAuto 放在有读写权限的文件夹。"); }
        catch (Exception) { Error(resp,500,"本地文件处理失败，请检查权限和可用空间。"); }
        finally { try { resp.Close(); } catch (Exception) { } }
    }

    private static void Route(HttpListenerRequest req, HttpListenerResponse resp)
    {
        if (!IPAddress.IsLoopback(req.RemoteEndPoint.Address) ||
            req.Headers["Host"] != origin.Substring("http://".Length))
            throw new RequestError(403,"仅允许当前本地地址。");
        string raw = req.RawUrl.Split('?')[0];
        if (!raw.StartsWith("/", StringComparison.Ordinal)) throw new RequestError(400,"路径格式错误。");
        string path = Uri.UnescapeDataString(raw.Substring(1));
        string method = req.HttpMethod;
        if (method == "GET")
        {
            if (path == "") path = Entry;
            if (path == Manifest) { Bytes(resp, manifestBytes, "application/json; charset=utf-8"); return; }
            if (Files.Contains(path)) { SendFile(resp, Local(path), Mime(path), false); return; }
        }
        if(method != "GET" && (method != "POST" || req.Headers["Origin"] != origin || req.Headers["X-CharaAuto"] != "1"))
            throw new RequestError(403,"写入仅限当前 charaAuto 页面。");
        RouteLibrary(req,resp,path);
    }

    private static bool ValidId(string id)
    {
        Guid guid;
        return id.Length == 32 && Guid.TryParseExact(id, "N", out guid);
    }

    private static bool IsPng(byte[] bytes)
    {
        if (bytes.Length < Signature.Length) return false;
        for (int i = 0; i < Signature.Length; i++) if (bytes[i] != Signature[i]) return false;
        return true;
    }

    private static void Save(string destination, byte[] bytes, bool replace)
    {
        string temp = Path.Combine(Path.GetDirectoryName(destination), Guid.NewGuid().ToString("N") + ".tmp");
        bool created = false;
        try {
            using (var f = new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                created = true;
                f.Write(bytes,0,bytes.Length);
                f.Flush(true);
            }
            if (replace && File.Exists(destination)) File.Replace(temp,destination,null);
            else File.Move(temp,destination);
            created = false;
        } finally {
            if (created) File.Delete(temp);
        }
    }

    private static void SendFile(HttpListenerResponse resp,string path,string type,bool card)
    {
        using (var f = new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read | FileShare.Delete)) {
            if (card) {
                byte[] signature = new byte[Signature.Length];
                if (f.Length > MaxPng || f.Read(signature,0,signature.Length) != signature.Length || !IsPng(signature))
                    throw new RequestError(400,"角色卡格式不正确。");
                f.Position = 0;
            }
            resp.ContentType = type;
            resp.ContentLength64 = f.Length;
            f.CopyTo(resp.OutputStream);
        }
    }

    private static string Mime(string path)
    {
        switch (Path.GetExtension(path).ToLowerInvariant()) {
            case ".html": return "text/html; charset=utf-8";
            case ".js": case ".mjs": return "text/javascript; charset=utf-8";
            case ".css": return "text/css; charset=utf-8";
            case ".json": return "application/json; charset=utf-8";
            case ".glb": return "model/gltf-binary";
            case ".zip": return "application/zip";
            case ".gltf": return "model/gltf+json";
            case ".png": return "image/png";
            case ".jpg": case ".jpeg": return "image/jpeg";
            case ".webp": return "image/webp";
            case ".svg": return "image/svg+xml";
            case ".ico": return "image/x-icon";
            case ".woff2": return "font/woff2";
            case ".wasm": return "application/wasm";
            case ".txt": case ".obj": return "text/plain; charset=utf-8";
            default: return "application/octet-stream";
        }
    }

    private static void Bytes(HttpListenerResponse resp,byte[] bytes,string type)
    {
        resp.ContentType = type;
        resp.ContentLength64 = bytes.Length;
        resp.OutputStream.Write(bytes,0,bytes.Length);
    }

    private static void Json(HttpListenerResponse resp,object data)
    {
        var serializer = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024 };
        Bytes(resp,Utf8.GetBytes(serializer.Serialize(data)),"application/json; charset=utf-8");
    }

    private static void Error(HttpListenerResponse resp,int status,string message)
    {
        try {
            resp.StatusCode = status;
            resp.KeepAlive = false;
            Json(resp,new { error = message });
        } catch (Exception) { }
    }
}
