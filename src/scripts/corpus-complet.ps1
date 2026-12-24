#requires -Version 5.1
# Corpus complet du banc : une diapositive par effet que PowerPoint sait créer, puis film de référence par PowerPoint.
param([Parameter(Mandatory=$true)][string]$Out, [string[]]$Families = @('EN','EX','EM','PA','DI','TR'), [int]$Height = 540, [int]$Fps = 30, [switch]$SansFilm)
$ErrorActionPreference = 'Stop'
if (Get-Process POWERPNT -ErrorAction SilentlyContinue) { throw 'PowerPoint est ouvert : fermez-le avant de lancer le banc.' }
New-Item -ItemType Directory -Force $Out | Out-Null
$log = Join-Path $Out 'journal.txt'
function Say($t) { $l = (Get-Date -Format 'HH:mm:ss') + ' ' + $t; Add-Content -LiteralPath $log -Value $l -Encoding UTF8; $l }
# Directions : (effet, direction) selon les énumérations publiques du modèle objet
$dirs = @(); foreach ($e in 2,7,12,22) { foreach ($k in 1,2,3,4) { $dirs += ,@($e,$k) } }; foreach ($k in 9,10,11,12) { $dirs += ,@(2,$k) }
foreach ($e in 3,5,14) { foreach ($k in 15,16) { $dirs += ,@($e,$k) } }; foreach ($e in 4,6,8,13) { foreach ($k in 18,19) { $dirs += ,@($e,$k) } }
foreach ($k in 23,24,25,26) { $dirs += ,@(16,$k) }; foreach ($k in 9,10,11,12) { $dirs += ,@(18,$k) }; foreach ($k in 18,19,20,21,22) { $dirs += ,@(23,$k) }
foreach ($k in 1,2,3,4,17) { $dirs += ,@(17,$k) }; foreach ($k in 15,16) { $dirs += ,@(19,$k) }
# Transitions : toutes les valeurs PpEntryEffect usuelles et récentes
$trans = @(257,258) + (513,514) + (769,770) + (1025,1026) + (1281..1288) + (1537) + (1793) + (2049..2056) + (2305,2306) + (2561..2564) + (2817..2820) + (3329..3332) + (3585..3588) + (3844) + (3845..3857) + (3858..3962)
$plage = @{ DI = 0..($dirs.Count - 1); TR = 0..($trans.Count - 1); EN = 1..53; EX = 1..53; EM = 54..84; PA = 85..149 }
$app = New-Object -ComObject PowerPoint.Application
try {
    Say "PowerPoint $($app.Version) build $($app.Build)"
    foreach ($fam in $Families) {
        $pres = $app.Presentations.Add(0); $pres.PageSetup.SlideWidth = 960; $pres.PageSetup.SlideHeight = 540
        $cases = @(); $refus = @(); $n = 0
        foreach ($e in $plage[$fam]) {
            $n++; $s = $pres.Slides.Add($n, 12)
            $r = $s.Shapes.AddShape(1, 380, 200, 200, 110); $r.Name = 'objet'
            $r.Fill.ForeColor.RGB = 0xD86F2E; $r.Line.ForeColor.RGB = 0x202020; $r.Line.Weight = 3
            $t = $r.TextFrame2.TextRange; $t.Text = 'Abc 123'; $t.Font.Name = 'Arial'; $t.Font.Size = 28; $t.Font.Fill.ForeColor.RGB = 0xFFFFFF
            if ($fam -eq 'TR') { try {
                $tr = $s.SlideShowTransition; $tr.EntryEffect = $trans[$e]; $tr.Duration = 1; $tr.AdvanceOnTime = -1; $tr.AdvanceOnClick = 0; $tr.AdvanceTime = 0.5
                $s.FollowMasterBackground = 0; $s.Background.Fill.ForeColor.RGB = $(if ($n % 2) { 0x603018 } else { 0xE8F4FF })
                if ($n % 2) { $r.Left = 90; $r.Top = 60; $r.Fill.ForeColor.RGB = 0x30C8FF; $t.Text = 'Impair' } else { $r.Left = 640; $r.Top = 330; $r.Width = 260; $t.Text = 'Pair' }
                $o = $s.Shapes.AddShape(9, 420, 210, 120, 120); $o.Line.Visible = 0; $o.Fill.ForeColor.RGB = $(if ($n % 2) { 0x4040E0 } else { 0x40A040 })
                $f = $null; $d = 1; $nom = 'transition'; $type = [int]$tr.EntryEffect; $film = 1500
            } catch { $refus += $trans[$e]; $s.Delete(); $n--; continue } } else { try {
                $ef = $(if ($fam -eq 'DI') { $dirs[$e][0] } else { $e })
                $f = $s.TimeLine.MainSequence.AddEffect($r, $ef, 0, 3)
                if ($fam -eq 'DI') { $f.EffectParameters.Direction = $dirs[$e][1] }
                if ($fam -eq 'EX') { $f.Exit = -1 }
                try { $f.Timing.Duration = 1 } catch {}
                $f.Timing.TriggerDelayTime = 0.3
                $d = [double]$f.Timing.Duration; $nom = [string]$f.DisplayName; $type = [int]$f.EffectType
                $film = 1000 + [int]($d * 1000); if ($f.EffectInformation.TextUnitEffect -ne 0) { $film += 3500 }
            } catch { $refus += $e; $s.Delete(); $n--; continue } }
            for ($b = 0; $b -lt 10; $b++) { $q = $s.Shapes.AddShape(1, 8 + 10 * $b, 520, 8, 8); $q.Line.Visible = 0; $q.Fill.ForeColor.RGB = $(if (($n -shr $b) -band 1) { 0 } else { 0xFFFFFF }) }
            if ($fam -ne 'TR') { $tr = $s.SlideShowTransition; $tr.AdvanceOnTime = -1; $tr.AdvanceOnClick = 0; $tr.AdvanceTime = [single]($film / 1000) }
            $cases += [ordered]@{ case = ('{0}-{1:000}' -f $fam, $n); family = $fam; slide = $n; effect = $e; type = $type; name = $nom; durMs = [int]($d * 1000); filmMs = $film; param = $(if ($fam -eq 'DI') { "$($dirs[$e])" } else { '' }); delayMs = 300; repeat = 1; autoReverse = $false }
        }
        $pptx = Join-Path $Out "$fam.pptx"; $pres.SaveAs($pptx)
        [IO.File]::WriteAllText((Join-Path $Out "$fam.json"), (ConvertTo-Json $cases -Depth 4))
        Say "$fam : $n cas ; refusés par PowerPoint : $($refus -join ',')"
        if (-not $SansFilm) {
            $mp4 = Join-Path $Out "$fam.mp4"; $pres.CreateVideo($mp4, -1, 5, $Height, $Fps, 100); $t0 = Get-Date
            do { Start-Sleep 2; $st = $pres.CreateVideoStatus } while ($st -in 1, 2)
            Say "$fam : film état $st en $([int]((Get-Date) - $t0).TotalSeconds) s"
        }
        $pres.Saved = -1; $pres.Close()
    }
    Say 'FIN'
} catch { Say "ERREUR $($_.Exception.Message)" } finally { try { $app.Quit() } catch {} }
