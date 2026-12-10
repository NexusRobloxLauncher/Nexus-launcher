// @ts-ignore
import { spawn, ChildProcess } from 'node:child_process';

export class MutexManager {
  private mutexProcess: ChildProcess | null = null;
  private isEnabled = false;

  constructor() {
    process.on('exit', () => this.stopMutex());
  }

  public isMutexActive(): boolean {
    return this.isEnabled;
  }

  public async toggleMutex(enable: boolean): Promise<boolean> {
    if (enable === this.isEnabled) return this.isEnabled;

    if (enable) {
      return this.startMutex();
    } else {
      this.stopMutex();
      return false;
    }
  }

  public async prepareBeforeLaunch(): Promise<void> {
    if (!this.isEnabled) return;
    // PowerShell'in kilitleri temizlemesini garantiye almak için bekleme süresini 1.5 saniyeye çıkardık
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  private startMutex(): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: boolean) => {
        if (!settled) {
          settled = true;
          resolve(result);
        }
      };

      const psScript = `
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'

Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" -ErrorAction SilentlyContinue |
  Where-Object {
    $_.ProcessId -ne $PID -and (
      $_.CommandLine -like '*-EncodedCommand*' -or
      $_.CommandLine -like '*ROBLOX_singleton*'
    )
  } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

$csharpCode = @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

public class RobloxMultiInstanceCleaner
{
    private const int SystemExtendedHandleInformation = 64;
    private const uint STATUS_INFO_LENGTH_MISMATCH = 0xC0000004;
    private const uint PROCESS_DUP_HANDLE = 0x0040;
    private const uint DUPLICATE_CLOSE_SOURCE = 0x0001;
    private const uint DUPLICATE_SAME_ACCESS = 0x0002;

    [StructLayout(LayoutKind.Sequential)]
    private struct SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX
    {
        public IntPtr Object;
        public IntPtr UniqueProcessId;
        public IntPtr HandleValue;
        public uint GrantedAccess;
        public ushort CreatorBackTraceIndex;
        public ushort ObjectTypeIndex;
        public uint HandleAttributes;
        public uint Reserved;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct UNICODE_STRING
    {
        public ushort Length;
        public ushort MaximumLength;
        public IntPtr Buffer;
    }

    [DllImport("ntdll.dll")]
    private static extern uint NtQuerySystemInformation(int SystemInformationClass, IntPtr SystemInformation, int SystemInformationLength, out int ReturnLength);

    [DllImport("ntdll.dll")]
    private static extern uint NtQueryObject(IntPtr Handle, int ObjectInformationClass, IntPtr ObjectInformation, int ObjectInformationLength, out int ReturnLength);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool DuplicateHandle(IntPtr hSourceProcessHandle, IntPtr hSourceHandle, IntPtr hTargetProcessHandle, out IntPtr lpTargetHandle, uint dwDesiredAccess, bool bInheritHandle, uint dwOptions);

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr hObject);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool SetWindowTextW(IntPtr hWnd, string lpString);

    private static string GetObjectString(IntPtr handle, int infoClass)
    {
        int length = 0x400;
        IntPtr buffer = Marshal.AllocHGlobal(length);
        try
        {
            int returnLength;
            uint status = NtQueryObject(handle, infoClass, buffer, length, out returnLength);
            if (status == STATUS_INFO_LENGTH_MISMATCH && returnLength > length)
            {
                Marshal.FreeHGlobal(buffer);
                length = returnLength;
                buffer = Marshal.AllocHGlobal(length);
                status = NtQueryObject(handle, infoClass, buffer, length, out returnLength);
            }
            if (status != 0) return null;

            UNICODE_STRING ustr = (UNICODE_STRING)Marshal.PtrToStructure(buffer, typeof(UNICODE_STRING));
            if (ustr.Buffer == IntPtr.Zero || ustr.Length == 0) return null;
            return Marshal.PtrToStringUni(ustr.Buffer, ustr.Length / 2);
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }

    public static void CleanRobloxInstances()
    {
        Process[] procs = Process.GetProcessesByName("RobloxPlayerBeta");
        if (procs == null || procs.Length == 0) return;

        for (int i = 0; i < procs.Length; i++)
        {
            try
            {
                if (procs[i].MainWindowHandle != IntPtr.Zero && procs[i].MainWindowTitle == "Roblox")
                {
                    SetWindowTextW(procs[i].MainWindowHandle, "Roblox [" + procs[i].Id + "]");
                }
            }
            catch {}
        }

        int length = 0x100000;
        IntPtr buffer = Marshal.AllocHGlobal(length);
        try
        {
            int returnLength;
            uint status;
            while ((status = NtQuerySystemInformation(SystemExtendedHandleInformation, buffer, length, out returnLength)) == STATUS_INFO_LENGTH_MISMATCH)
            {
                Marshal.FreeHGlobal(buffer);
                length = returnLength > length ? returnLength + 0x20000 : length * 2;
                buffer = Marshal.AllocHGlobal(length);
            }
            if (status != 0) return;

            long handleCount = IntPtr.Size == 8 ? Marshal.ReadInt64(buffer) : Marshal.ReadInt32(buffer);
            long offset = IntPtr.Size * 2;
            int structSize = Marshal.SizeOf(typeof(SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX));

            for (int p = 0; p < procs.Length; p++)
            {
                int targetPid = procs[p].Id;
                IntPtr hProc = OpenProcess(PROCESS_DUP_HANDLE, false, targetPid);
                if (hProc == IntPtr.Zero) continue;

                try
                {
                    long currentOffset = offset;
                    for (long i = 0; i < handleCount; i++)
                    {
                        IntPtr entryPtr = new IntPtr(buffer.ToInt64() + currentOffset);
                        currentOffset += structSize;

                        long entryPid = IntPtr.Size == 8 ? Marshal.ReadInt64(entryPtr, IntPtr.Size) : Marshal.ReadInt32(entryPtr, IntPtr.Size);
                        if (entryPid != targetPid) continue;

                        IntPtr handleValue = Marshal.ReadIntPtr(entryPtr, IntPtr.Size * 2);
                        IntPtr hDup;
                        if (!DuplicateHandle(hProc, handleValue, GetCurrentProcess(), out hDup, 0, false, DUPLICATE_SAME_ACCESS)) continue;

                        string typeName = null;
                        string objName = null;
                        try
                        {
                            typeName = GetObjectString(hDup, 2);
                            if (typeName == "Event" || typeName == "Mutant" || typeName == "Semaphore" || typeName == "Section")
                            {
                                objName = GetObjectString(hDup, 1);
                            }
                        }
                        finally { CloseHandle(hDup); }

                        if (objName != null && objName.IndexOf("ROBLOX_singleton", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            IntPtr dummy;
                            if (DuplicateHandle(hProc, handleValue, IntPtr.Zero, out dummy, 0, false, DUPLICATE_CLOSE_SOURCE))
                            {
                                Console.Out.WriteLine("CLOSED_HANDLE:" + targetPid + ":" + objName);
                                Console.Out.Flush();
                            }
                        }
                    }
                }
                finally { CloseHandle(hProc); }
            }
        }
        finally { Marshal.FreeHGlobal(buffer); }
    }
}
"@

Add-Type -TypeDefinition $csharpCode -Language CSharp

[Console]::Out.WriteLine('MUTEX_HELD')
[Console]::Out.Flush()

while ($true) {
  [RobloxMultiInstanceCleaner]::CleanRobloxInstances()
  [System.Threading.Thread]::Sleep(500)
}
`;

      // @ts-ignore
      const encodedCommand = Buffer.from(psScript, 'utf16le').toString('base64');

      this.mutexProcess = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodedCommand],
        {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        }
      );

      this.mutexProcess.stdout?.on('data', (data: any) => {
        const output = data.toString();
        if (output.includes('MUTEX_HELD')) {
          this.isEnabled = true;
          finish(true);
        }
      });

      this.mutexProcess.stderr?.on('data', (data: any) => {
        const msg = data.toString().trim();
        if (msg && !msg.startsWith('#< CLIXML')) {
          console.error('[MutexManager Hatası]:', msg);
        }
      });

      this.mutexProcess.on('exit', () => {
        this.isEnabled = false;
        this.mutexProcess = null;
        finish(false);
      });

      setTimeout(() => finish(false), 7000);
    });
  }

  public stopMutex(): void {
    if (this.mutexProcess) {
      this.mutexProcess.kill();
      this.mutexProcess = null;
    }
    this.isEnabled = false;
  }
}

export const mutexManager = new MutexManager();