; AstraForge Engine — Windows installer (Inno Setup 6).
;
; Built by .github/workflows/release.yml on the Windows runner:
;   ISCC.exe /DMyAppVersion=1.5.0 /DStageDir=..\AstraForge-v1.5.0-windows-x64 installer\astraforge.iss
; Produces AstraForgeSetup-<version>.exe with Start-menu + desktop shortcuts and an uninstaller.

#ifndef MyAppVersion
  #define MyAppVersion "0.0.0"
#endif
#ifndef StageDir
  #define StageDir "..\AstraForge-windows-x64"
#endif

#define MyAppName "AstraForge Engine"
#define MyAppPublisher "AstraForge"
#define MyAppExeName "astraforge_launcher.exe"

[Setup]
AppId={{7C4C1B2E-5F2A-4C6D-9B7E-2A45F0D1A5C3}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\AstraForge Engine
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputBaseFilename=AstraForgeSetup-{#MyAppVersion}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\bin\{#MyAppExeName}
LicenseFile={#StageDir}\LICENSE
SetupIconFile=..\native\assets\astraforge.ico
InfoBeforeFile={#StageDir}\RUN.txt

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#StageDir}\bin\*"; DestDir: "{app}\bin"; Flags: ignoreversion
Source: "{#StageDir}\samples\*"; DestDir: "{app}\samples"; Flags: ignoreversion
Source: "{#StageDir}\docs\*"; DestDir: "{app}\docs"; Flags: ignoreversion recursesubdirs
Source: "{#StageDir}\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#StageDir}\RUN.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#StageDir}\LICENSE"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\bin\{#MyAppExeName}"
Name: "{group}\AstraForge Editor"; Filename: "{app}\bin\astraforge_editor.exe"
Name: "{group}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\bin\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\bin\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
