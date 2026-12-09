Add-Type -AssemblyName System.Drawing

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$AssetsDir = Join-Path $RootDir "assets"
New-Item -ItemType Directory -Force -Path $AssetsDir | Out-Null

function New-NexusLogoBitmap([int]$Size) {
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $pad = [float]($Size * 0.06)
    $rect = [System.Drawing.RectangleF]::new($pad, $pad, ($Size - 2 * $pad), ($Size - 2 * $pad))

    # Cosmic outer ring gradient (cyan -> violet)
    $rimBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        [System.Drawing.PointF]::new($pad, $pad),
        [System.Drawing.PointF]::new($Size - $pad, $Size - $pad),
        [System.Drawing.Color]::FromArgb(255, 103, 232, 249),
        [System.Drawing.Color]::FromArgb(255, 139, 92, 246)
    )
    $rimPenWidth = [Math]::Max(1.5, $Size * 0.065)
    $rimPen = New-Object System.Drawing.Pen($rimBrush, $rimPenWidth)

    # Liquid obsidian sphere body
    $bodyPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $bodyPath.AddEllipse($rect)
    $pgb = New-Object System.Drawing.Drawing2D.PathGradientBrush($bodyPath)
    $pgb.CenterPoint = [System.Drawing.PointF]::new($Size * 0.42, $Size * 0.36)
    $pgb.CenterColor = [System.Drawing.Color]::FromArgb(255, 42, 34, 86)
    $pgb.SurroundColors = @([System.Drawing.Color]::FromArgb(255, 9, 11, 18))

    $g.FillEllipse($pgb, $rect)
    $g.DrawEllipse($rimPen, $rect)

    # Subtle specular highlight arc on top-left
    $highlightRect = [System.Drawing.RectangleF]::new($Size * 0.22, $Size * 0.16, $Size * 0.38, $Size * 0.18)
    $hiBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(48, 255, 255, 255))
    $g.FillEllipse($hiBrush, $highlightRect)

    # Grok-style luminous angled cosmic eyes
    $eyeBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(250, 244, 245, 255))
    $eyeW = [float]($Size * 0.175)
    $eyeH = [float]($Size * 0.235)

    $g.TranslateTransform($Size * 0.355, $Size * 0.51)
    $g.RotateTransform(-11)
    $g.FillEllipse($eyeBrush, -$eyeW / 2, -$eyeH / 2, $eyeW, $eyeH)
    $g.ResetTransform()

    $g.TranslateTransform($Size * 0.645, $Size * 0.51)
    $g.RotateTransform(11)
    $g.FillEllipse($eyeBrush, -$eyeW / 2, -$eyeH / 2, $eyeW, $eyeH)
    $g.ResetTransform()

    $hiBrush.Dispose()
    $eyeBrush.Dispose()
    $pgb.Dispose()
    $bodyPath.Dispose()
    $rimPen.Dispose()
    $rimBrush.Dispose()
    $g.Dispose()
    return $bmp
}

$png256 = New-NexusLogoBitmap 256
$pngPath = Join-Path $AssetsDir "nexus.png"
$png256.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
$png256.Dispose()

# Write multi-resolution PNG-encoded ICO (16, 32, 48, 256)
$sizes = @(16, 32, 48, 256)
$icoPath = Join-Path $AssetsDir "nexus.ico"
$entries = @()
foreach ($sz in $sizes) {
    $bmp = New-NexusLogoBitmap $sz
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()
    $ms.Dispose()
    $bmp.Dispose()
    $entries += @{ Size = $sz; Data = $bytes }
}

$fs = [System.IO.File]::Open($icoPath, [System.IO.FileMode]::Create)
$bw = New-Object System.IO.BinaryWriter($fs)
# ICONDIR header: 0, 1 (ICO), count
$bw.Write([uint16]0)
$bw.Write([uint16]1)
$bw.Write([uint16]$entries.Count)

$offset = 6 + (16 * $entries.Count)
foreach ($e in $entries) {
    $dimByte = if ($e.Size -ge 256) { [byte]0 } else { [byte]$e.Size }
    $bw.Write($dimByte)            # width
    $bw.Write($dimByte)            # height
    $bw.Write([byte]0)             # color count
    $bw.Write([byte]0)             # reserved
    $bw.Write([uint16]1)           # planes
    $bw.Write([uint16]32)          # bpp
    $bw.Write([uint32]$e.Data.Length)
    $bw.Write([uint32]$offset)
    $offset += $e.Data.Length
}
foreach ($e in $entries) {
    $bw.Write($e.Data)
}
$bw.Flush()
$bw.Dispose()
$fs.Dispose()

Write-Output "Generated $pngPath and $icoPath"
