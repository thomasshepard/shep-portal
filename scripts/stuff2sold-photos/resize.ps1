# Writes an upright JPEG copy of -In, at most 2000 x 2666, to -Out. JPG and PNG only.
param([Parameter(Mandatory)][string]$In, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile($In)
try {
  if ($img.PropertyIdList -contains 0x0112) {
    $turn = switch ($img.GetPropertyItem(0x0112).Value[0]) { 2 {'RotateNoneFlipX'} 3 {'Rotate180FlipNone'} 4 {'Rotate180FlipX'} 5 {'Rotate90FlipX'} 6 {'Rotate90FlipNone'} 7 {'Rotate270FlipX'} 8 {'Rotate270FlipNone'} default {$null} }
    if ($turn) { $img.RotateFlip([System.Drawing.RotateFlipType]$turn) }
  }
  $scale = [Math]::Min(1.0, [Math]::Min(2000 / $img.Width, 2666 / $img.Height))
  $bmp = New-Object System.Drawing.Bitmap ([int][Math]::Round($img.Width * $scale)), ([int][Math]::Round($img.Height * $scale))
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.Clear([System.Drawing.Color]::White)
  $g.DrawImage($img, 0, 0, $bmp.Width, $bmp.Height)
  $jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq 'image/jpeg'
  $p = New-Object System.Drawing.Imaging.EncoderParameters 1
  $p.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]85)
  $bmp.Save($Out, $jpeg, $p)
  $g.Dispose(); $bmp.Dispose()
} finally { $img.Dispose() }
