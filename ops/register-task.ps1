# Windows 작업 스케줄러 등록. 그냥 실행하면 설정만 보여 주고 등록하지 않는다.
#   powershell -ExecutionPolicy Bypass -File ops\register-task.ps1              보기만
#   powershell -ExecutionPolicy Bypass -File ops\register-task.ps1 -Register    등록
#   powershell -ExecutionPolicy Bypass -File ops\register-task.ps1 -Remove      해제
param([switch]$Register, [switch]$Remove, [string]$At = "06:10")
$name = "NongsanDaily"
if ($Remove) { if (-not (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue)) { "등록된 작업이 없습니다: $name"; exit }; Unregister-ScheduledTask -TaskName $name -Confirm:$false; "해제함: $name"; exit }
$action = New-ScheduledTaskAction -Execute (Join-Path $PSScriptRoot "daily.cmd")
$trigger = New-ScheduledTaskTrigger -Daily -At $At
# 컴퓨터가 꺼져 있었으면 켜진 뒤 바로 실행하고, 겹쳐 실행하지 않으며, 3시간이 넘으면 멈춘다
$set = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 3) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$task = New-ScheduledTask -Action $action -Trigger $trigger -Settings $set
"작업 이름: $name / 매일 $At / 실행: $($action.Execute)"
if ($Register) { Register-ScheduledTask -TaskName $name -InputObject $task | Out-Null; "등록함" } else { "등록하지 않음 (등록하려면 -Register)" }
