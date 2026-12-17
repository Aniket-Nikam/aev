using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ThePursuit.DesktopPoc
{
    public class PursuitHostForm : Form
    {
        private const string MutexName = "Local\\ThePursuit_OptionA_PoC_InstanceLock_V1";
        private readonly string _repoRoot;
        private readonly string _distDir;
        private readonly string _schemaDir;
        private readonly string _workDir;
        private readonly string _dbPath;
        private readonly string _ipcToken;
        private readonly bool _verifyMode;
        private readonly string _verifyOutJson;
        private readonly string _verifyShotPng;

        private NotifyIcon _trayIcon;
        private WebView2 _webView;
        private Process _daemonProcess;
        private int _daemonPort = 0;
        private int _daemonRestartCount = 0;
        private bool _allowExit = false;
        private readonly object _daemonLock = new object();
        private TaskCompletionSource<bool> _daemonReadyTcs;
        private TaskCompletionSource<bool> _uiVerifiedTcs = new TaskCompletionSource<bool>();
        private TaskCompletionSource<bool> _blockedNavTcs = new TaskCompletionSource<bool>();

        private string _webview2Version = "";
        private string _blockedUrlSeen = "";
        private string _dpapiSummary = "";
        private bool _dpapiOk = false;
        private bool _unauth401Ok = false;
        private bool _duplicateBlockedOk = false;
        private bool _closeToTrayOk = false;
        private bool _crashRecoveryOk = false;
        private int _postCrashProbeCount = 0;
        private string _postCrashIntegrity = "";
        private long _hostPrivateMb = 0;
        private long _daemonWorkingMb = 0;
        private long _webview2RendererMb = 0;
        private double _idleCpuPct = 0;
        private bool _gracefulDaemonExitOk = false;

        public PursuitHostForm(
            string repoRoot,
            string workDir,
            bool verifyMode,
            string verifyOutJson,
            string verifyShotPng)
        {
            _repoRoot = repoRoot;
            _distDir = Path.Combine(repoRoot, "apps", "desktop-poc", "dist");
            _schemaDir = Path.Combine(repoRoot, "docs", "schema");
            _workDir = workDir;
            _dbPath = Path.Combine(workDir, verifyMode ? "poc-runtime.sqlite" : "workspace.sqlite");
            _ipcToken = GenerateHexToken(32);
            _verifyMode = verifyMode;
            _verifyOutJson = verifyOutJson;
            _verifyShotPng = verifyShotPng;

            this.Text = "Learning workspace";
            this.Width = 980;
            this.Height = 720;
            this.StartPosition = FormStartPosition.CenterScreen;
            if (_verifyMode)
            {
                this.ShowInTaskbar = false;
                this.Opacity = 0.01;
            }

            SetupTray();
            _webView = new WebView2();
            _webView.Dock = DockStyle.Fill;
            this.Controls.Add(_webView);

            this.Load += OnFormLoad;
            this.FormClosing += OnFormClosing;
        }

        private static string GenerateHexToken(int bytesLen)
        {
            byte[] buf = new byte[bytesLen];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider())
            {
                rng.GetBytes(buf);
            }
            StringBuilder sb = new StringBuilder(bytesLen * 2);
            for (int i = 0; i < buf.Length; i++)
            {
                sb.Append(buf[i].ToString("x2"));
            }
            return sb.ToString();
        }

        private Icon CreateDynamicTrayIcon()
        {
            Bitmap bmp = new Bitmap(16, 16);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.Transparent);
                using (Brush bg = new SolidBrush(Color.FromArgb(15, 118, 110)))
                {
                    g.FillEllipse(bg, 1, 1, 14, 14);
                }
                using (Pen p = new Pen(Color.White, 2f))
                {
                    g.DrawArc(p, 4, 4, 8, 8, 0, 270);
                }
            }
            return Icon.FromHandle(bmp.GetHicon());
        }

        private void SetupTray()
        {
            ContextMenu menu = new ContextMenu();
            menu.MenuItems.Add("Open Window", new EventHandler(delegate { RestoreWindow(); }));
            menu.MenuItems.Add("Minimize to Tray", new EventHandler(delegate { this.Hide(); }));
            menu.MenuItems.Add("-");
            menu.MenuItems.Add("Exit Application (Clean Shutdown)", new EventHandler(delegate { RequestExitAsync(); }));

            _trayIcon = new NotifyIcon();
            _trayIcon.Text = "Learning workspace";
            _trayIcon.Icon = CreateDynamicTrayIcon();
            _trayIcon.ContextMenu = menu;
            _trayIcon.DoubleClick += new EventHandler(delegate { RestoreWindow(); });
            _trayIcon.Visible = true;
        }

        private void RestoreWindow()
        {
            this.Opacity = 1.0;
            this.ShowInTaskbar = true;
            this.Show();
            if (this.WindowState == FormWindowState.Minimized)
            {
                this.WindowState = FormWindowState.Normal;
            }
            this.Activate();
        }

        private async void OnFormLoad(object sender, EventArgs e)
        {
            try
            {
                await StartDaemonAsync(0);
                string wv2UserDir = Path.Combine(_workDir, "webview2-profile");
                Directory.CreateDirectory(wv2UserDir);
                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, wv2UserDir, null);
                await _webView.EnsureCoreWebView2Async(env);

                CoreWebView2 core = _webView.CoreWebView2;
                _webview2Version = core.Environment.BrowserVersionString;
                core.DocumentTitleChanged += delegate { if (!_verifyMode && core.DocumentTitle.Length > 0) { this.Text = core.DocumentTitle; _trayIcon.Text = this.Text.Substring(0, Math.Min(63, this.Text.Length)); } };
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreDefaultContextMenusEnabled = true;

                core.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs args)
                {
                    string allowedPrefix = string.Format("http://127.0.0.1:{0}/", _daemonPort);
                    if (!args.Uri.StartsWith(allowedPrefix, StringComparison.OrdinalIgnoreCase) && args.Uri != "about:blank")
                    {
                        args.Cancel = true;
                        _blockedUrlSeen = args.Uri;
                        string json = string.Format("{{\"type\":\"nav_blocked\",\"url\":\"{0}\"}}", EscapeJson(args.Uri));
                        core.PostWebMessageAsJson(json);
                        _blockedNavTcs.TrySetResult(true);
                    }
                };

                core.WebMessageReceived += OnWebMessageReceived;
                core.Navigate(string.Format("http://127.0.0.1:{0}/index.html{1}", _daemonPort, _verifyMode ? "?probe" : ""));

                if (_verifyMode)
                {
                    await RunAutomatedSelfTestsAsync();
                }
            }
            catch (Exception ex)
            {
                WriteFailureAndExit(ex.ToString());
            }
        }

        private void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            string sourceOrigin = args.Source ?? "";
            string expectedPrefix = string.Format("http://127.0.0.1:{0}/", _daemonPort);
            if (!sourceOrigin.StartsWith(expectedPrefix, StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            string msg = args.TryGetWebMessageAsString();
            if (msg.Contains("\"ui_ready\""))
            {
                string handshake = string.Format(
                    "{{\"type\":\"host_handshake\",\"daemonPort\":{0},\"apiToken\":\"{1}\",\"hostPid\":{2},\"webview2Version\":\"{3}\",\"singleInstanceMutex\":\"{4}\"}}",
                    _daemonPort,
                    EscapeJson(_ipcToken),
                    Process.GetCurrentProcess().Id,
                    EscapeJson(_webview2Version),
                    EscapeJson(MutexName)
                );
                _webView.CoreWebView2.PostWebMessageAsJson(handshake);
            }
            else if (msg.Contains("\"ui_verified\""))
            {
                _unauth401Ok = msg.Contains("\"unauthStatus\":401");
                _uiVerifiedTcs.TrySetResult(true);
            }
            else if (msg.Contains("\"dpapi_roundtrip\""))
            {
                RunDpapiProbe();
            }
            else if (msg.Contains("\"test_blocked_nav\""))
            {
                _webView.CoreWebView2.Navigate("https://example.com/");
            }
            else if (msg.Contains("\"hide_to_tray\""))
            {
                this.Hide();
            }
            else if (msg.Contains("\"exit_app\""))
            {
                RequestExitAsync();
            }
        }

        private void RunDpapiProbe()
        {
            string sampleSecret = "gsk_synthetic_dpapi_test_9911";
            byte[] plain = Encoding.UTF8.GetBytes(sampleSecret);
            byte[] cipher = ProtectedData.Protect(plain, null, DataProtectionScope.CurrentUser);
            string dpapiPath = Path.Combine(_workDir, "secret.dpapi.bin");
            File.WriteAllBytes(dpapiPath, cipher);
            byte[] readCipher = File.ReadAllBytes(dpapiPath);
            byte[] recovered = ProtectedData.Unprotect(readCipher, null, DataProtectionScope.CurrentUser);
            string recoveredText = Encoding.UTF8.GetString(recovered);

            bool differsFromPlain = !Encoding.UTF8.GetString(readCipher).Contains("gsk_synthetic");
            _dpapiOk = (recoveredText == sampleSecret) && differsFromPlain;
            _dpapiSummary = string.Format("Encrypted {0}B -> Unprotected Match={1}", readCipher.Length, _dpapiOk);

            if (_webView != null && _webView.CoreWebView2 != null)
            {
                string json = string.Format("{{\"type\":\"dpapi_result\",\"summary\":\"{0}\"}}", EscapeJson(_dpapiSummary));
                _webView.CoreWebView2.PostWebMessageAsJson(json);
            }
        }

        private async Task StartDaemonAsync(int fixedPort)
        {
            lock (_daemonLock)
            {
                _daemonReadyTcs = new TaskCompletionSource<bool>();
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = "node";
                psi.Arguments = string.Format("\"{0}\"", Path.Combine(_repoRoot, "apps", "desktop-poc", "daemon", "server.ts"));
                psi.WorkingDirectory = _repoRoot;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.EnvironmentVariables["PURSUIT_DIST_DIR"] = _distDir;
                psi.EnvironmentVariables["PURSUIT_SCHEMA_DIR"] = _schemaDir;
                psi.EnvironmentVariables["PURSUIT_DB_PATH"] = _dbPath;
                psi.EnvironmentVariables["PURSUIT_IPC_TOKEN"] = _ipcToken;
                psi.EnvironmentVariables["PURSUIT_PORT"] = fixedPort.ToString();

                Process p = new Process();
                p.StartInfo = psi;
                p.EnableRaisingEvents = true;
                p.OutputDataReceived += delegate(object sender, DataReceivedEventArgs ev)
                {
                    if (!string.IsNullOrEmpty(ev.Data) && ev.Data.StartsWith("DAEMON_READY "))
                    {
                        string[] parts = ev.Data.Split(' ');
                        for (int i = 0; i < parts.Length; i++)
                        {
                            if (parts[i].StartsWith("port="))
                            {
                                _daemonPort = int.Parse(parts[i].Substring(5));
                            }
                        }
                        _daemonReadyTcs.TrySetResult(true);
                    }
                };
                p.Exited += delegate
                {
                    if (!_allowExit)
                    {
                        _daemonRestartCount++;
                        ThreadPool.QueueUserWorkItem(delegate
                        {
                            Thread.Sleep(250);
                            if (!_allowExit)
                            {
                                try { StartDaemonAsync(_daemonPort).Wait(); } catch { }
                            }
                        });
                    }
                };
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                _daemonProcess = p;
            }
            await _daemonReadyTcs.Task;
        }

        private async Task RunAutomatedSelfTestsAsync()
        {
            // 1. Wait for React UI mount + loopback API handshake
            await Task.WhenAny(_uiVerifiedTcs.Task, Task.Delay(10000));
            if (!_uiVerifiedTcs.Task.IsCompleted)
            {
                throw new Exception("Timed out waiting for React UI mount inside WebView2");
            }

            // 2. DPAPI roundtrip
            RunDpapiProbe();

            // 3. External WebView2 navigation block check
            _webView.CoreWebView2.Navigate("https://example.com/");
            await Task.WhenAny(_blockedNavTcs.Task, Task.Delay(5000));
            bool navBlockedOk = _blockedNavTcs.Task.IsCompleted && _blockedUrlSeen.StartsWith("https://example.com");

            // Give React UI one tick to render updated DOM badges cleanly before capture
            await Task.Delay(250);
            Directory.CreateDirectory(Path.GetDirectoryName(_verifyShotPng));
            using (FileStream fs = File.Create(_verifyShotPng))
            {
                await _webView.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, fs);
            }

            // Measure WebView2 renderer process tree working set while UI window is open
            Process[] wvProcs = Process.GetProcessesByName("msedgewebview2");
            long wvTotalBytes = 0;
            for (int i = 0; i < wvProcs.Length; i++)
            {
                try { wvTotalBytes += wvProcs[i].WorkingSet64; } catch { }
            }
            _webview2RendererMb = wvTotalBytes / (1024 * 1024);

            // 4. Test Single-Instance enforcement using self binary
            ProcessStartInfo dupPsi = new ProcessStartInfo();
            dupPsi.FileName = Process.GetCurrentProcess().MainModule.FileName;
            dupPsi.Arguments = "--check-duplicate-instance";
            dupPsi.UseShellExecute = false;
            dupPsi.CreateNoWindow = true;
            Process dupProc = Process.Start(dupPsi);
            dupProc.WaitForExit(5000);
            _duplicateBlockedOk = (dupProc.ExitCode == 42);

            // 5. Simulate Window Close -> Close-to-Tray behavior
            this.Close();
            await Task.Delay(200);
            using (HttpClient http = new HttpClient())
            {
                http.DefaultRequestHeaders.Add("x-pursuit-token", _ipcToken);
                HttpResponseMessage trayHealth = await http.GetAsync(string.Format("http://127.0.0.1:{0}/api/health", _daemonPort));
                _closeToTrayOk = (!this.Visible && _trayIcon.Visible && trayHealth.IsSuccessStatusCode);
            }

            // 6. Measure idle CPU & memory consumption while hidden-to-tray
            Process hostProc = Process.GetCurrentProcess();
            TimeSpan cpuStart = hostProc.TotalProcessorTime;
            DateTime wallStart = DateTime.UtcNow;
            await Task.Delay(1200);
            TimeSpan cpuEnd = hostProc.TotalProcessorTime;
            DateTime wallEnd = DateTime.UtcNow;
            double elapsedMs = Math.Max(1.0, (wallEnd - wallStart).TotalMilliseconds);
            _idleCpuPct = Math.Round(((cpuEnd - cpuStart).TotalMilliseconds / (elapsedMs * Environment.ProcessorCount)) * 100.0, 3);
            _hostPrivateMb = hostProc.PrivateMemorySize64 / (1024 * 1024);
            _daemonWorkingMb = (_daemonProcess != null && !_daemonProcess.HasExited) ? _daemonProcess.WorkingSet64 / (1024 * 1024) : 0;

            // 7. Test unexpected Node daemon termination & crash recovery + DB WAL integrity
            int originalDaemonPid = _daemonProcess.Id;
            _daemonProcess.Kill();
            for (int w = 0; w < 25; w++)
            {
                await Task.Delay(180);
                if (_daemonProcess != null && !_daemonProcess.HasExited && _daemonProcess.Id != originalDaemonPid)
                {
                    break;
                }
            }
            using (HttpClient http = new HttpClient())
            {
                http.DefaultRequestHeaders.Add("x-pursuit-token", _ipcToken);
                for (int t = 0; t < 15; t++)
                {
                    try
                    {
                        HttpResponseMessage res = await http.GetAsync(string.Format("http://127.0.0.1:{0}/api/health", _daemonPort));
                        if (res.IsSuccessStatusCode)
                        {
                            string body = await res.Content.ReadAsStringAsync();
                            _crashRecoveryOk = (_daemonRestartCount >= 1) && body.Contains("\"integrityCheck\":\"ok\"");
                            _postCrashIntegrity = body.Contains("\"integrityCheck\":\"ok\"") ? "ok" : "error";
                            int idx = body.IndexOf("\"probeWrites\":");
                            if (idx >= 0)
                            {
                                string sub = body.Substring(idx + 14);
                                int comma = sub.IndexOf(',');
                                if (comma > 0) _postCrashProbeCount = int.Parse(sub.Substring(0, comma));
                            }
                            break;
                        }
                    }
                    catch { }
                    await Task.Delay(150);
                }
            }

            // 8. Graceful Shutdown
            _allowExit = true;
            try
            {
                using (HttpClient http = new HttpClient())
                {
                    http.DefaultRequestHeaders.Add("x-pursuit-token", _ipcToken);
                    await http.PostAsync(string.Format("http://127.0.0.1:{0}/api/shutdown", _daemonPort), new StringContent("{}"));
                }
                if (_daemonProcess != null) _gracefulDaemonExitOk = _daemonProcess.WaitForExit(4000);
            }
            catch { }

            string report = string.Format(
                "{{\n" +
                "  \"status\": \"{0}\",\n" +
                "  \"webview2Version\": \"{1}\",\n" +
                "  \"uiMountedAndVerified\": true,\n" +
                "  \"unauthenticatedLoopbackRejected401\": {2},\n" +
                "  \"navigationRestrictionBlockedExternal\": {3},\n" +
                "  \"blockedUrl\": \"{4}\",\n" +
                "  \"dpapiProtectedAndVerified\": {5},\n" +
                "  \"singleInstanceMutexEnforced\": {6},\n" +
                "  \"closeToTrayKeptDaemonAlive\": {7},\n" +
                "  \"daemonCrashRecoveryCount\": {8},\n" +
                "  \"daemonCrashRecoveredOk\": {9},\n" +
                "  \"postCrashSqliteIntegrity\": \"{10}\",\n" +
                "  \"postCrashPreservedProbeWrites\": {11},\n" +
                "  \"hostPrivateMemoryMb\": {12},\n" +
                "  \"daemonWorkingSetMb\": {13},\n" +
                "  \"webview2SubprocessTreeMbWhileUiOpen\": {14},\n" +
                "  \"idleCpuPct\": {15},\n" +
                "  \"gracefulShutdownClean\": {16},\n" +
                "  \"screenshotPng\": \"{17}\"\n" +
                "}}\n",
                (_unauth401Ok && navBlockedOk && _dpapiOk && _duplicateBlockedOk && _closeToTrayOk && _crashRecoveryOk && _gracefulDaemonExitOk) ? "PASSED" : "FAILED",
                EscapeJson(_webview2Version),
                _unauth401Ok ? "true" : "false",
                navBlockedOk ? "true" : "false",
                EscapeJson(_blockedUrlSeen),
                _dpapiOk ? "true" : "false",
                _duplicateBlockedOk ? "true" : "false",
                _closeToTrayOk ? "true" : "false",
                _daemonRestartCount,
                _crashRecoveryOk ? "true" : "false",
                EscapeJson(_postCrashIntegrity),
                _postCrashProbeCount,
                _hostPrivateMb,
                _daemonWorkingMb,
                _webview2RendererMb,
                _idleCpuPct.ToString(System.Globalization.CultureInfo.InvariantCulture),
                _gracefulDaemonExitOk ? "true" : "false",
                EscapeJson(_verifyShotPng)
            );
            File.WriteAllText(_verifyOutJson, report, Encoding.UTF8);

            _trayIcon.Visible = false;
            _trayIcon.Dispose();
            Application.Exit();
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (!_allowExit && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                this.Hide();
                return;
            }
            CleanupOnFinalExit();
        }

        private async void RequestExitAsync()
        {
            _allowExit = true;
            try
            {
                using (HttpClient http = new HttpClient())
                {
                    http.DefaultRequestHeaders.Add("x-pursuit-token", _ipcToken);
                    await http.PostAsync(string.Format("http://127.0.0.1:{0}/api/shutdown", _daemonPort), new StringContent("{}"));
                }
            }
            catch { }
            CleanupOnFinalExit();
            Application.Exit();
        }

        private void CleanupOnFinalExit()
        {
            _allowExit = true;
            try
            {
                if (_daemonProcess != null && !_daemonProcess.HasExited)
                {
                    _daemonProcess.WaitForExit(1500);
                    if (!_daemonProcess.HasExited) _daemonProcess.Kill();
                }
            }
            catch { }
            if (_trayIcon != null)
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
            }
        }

        private void WriteFailureAndExit(string err)
        {
            if (_verifyMode && !string.IsNullOrEmpty(_verifyOutJson))
            {
                File.WriteAllText(_verifyOutJson, string.Format("{{\"status\":\"FAILED\",\"error\":\"{0}\"}}", EscapeJson(err)), Encoding.UTF8);
            }
            CleanupOnFinalExit();
            Environment.Exit(1);
        }

        private static string EscapeJson(string s)
        {
            if (s == null) return "";
            return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", "\\n");
        }

        [STAThread]
        public static int Main(string[] args)
        {
            if (args.Length > 0 && args[0] == "--check-duplicate-instance")
            {
                bool createdDup = false;
                using (Mutex dupM = new Mutex(true, MutexName, out createdDup))
                {
                    return createdDup ? 0 : 42;
                }
            }

            bool createdNew = false;
            using (Mutex instanceMutex = new Mutex(true, MutexName, out createdNew))
            {
                if (!createdNew)
                {
                    return 42;
                }

                bool verifyMode = false;
                string repoRoot = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", "..", ".."));
                string workDir = Path.Combine(Path.GetTempPath(), "pursuit-poc-work-" + Guid.NewGuid().ToString("N").Substring(0, 8));
                string outJson = "";
                string outPng = "";

                for (int i = 0; i < args.Length; i++)
                {
                    if (args[i] == "--verify" && i + 2 < args.Length)
                    {
                        verifyMode = true;
                        outJson = args[i + 1];
                        outPng = args[i + 2];
                        i += 2;
                    }
                    else if (args[i] == "--repo-root" && i + 1 < args.Length)
                    {
                        repoRoot = args[++i];
                    }
                }

                if (!verifyMode) workDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ThePursuit", "desktop-public-v1");
                Directory.CreateDirectory(workDir);
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                PursuitHostForm form = new PursuitHostForm(repoRoot, workDir, verifyMode, outJson, outPng);
                Application.Run(form);

                if (verifyMode) { try { Directory.Delete(workDir, true); } catch { } }
                return 0;
            }
        }
    }
}
