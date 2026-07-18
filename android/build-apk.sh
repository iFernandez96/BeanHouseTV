#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SDK=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}
if [ ! -f "$SDK/platforms/android-23/android.jar" ] || [ ! -x "$SDK/build-tools/28.0.3/aapt" ]; then
  SDK=
  for candidate in /usr/lib/android-sdk "$HOME/.local/share/android-sdk" "$HOME/Android/Sdk"; do
    if [ -f "$candidate/platforms/android-23/android.jar" ] && [ -x "$candidate/build-tools/28.0.3/aapt" ]; then
      SDK=$candidate
      break
    fi
  done
fi
if [ -z "$SDK" ]; then
  echo "Android SDK with platform 23 was not found. Set ANDROID_SDK_ROOT." >&2
  exit 1
fi
PLATFORM="$SDK/platforms/android-23/android.jar"
TOOLS=${ANDROID_BUILD_TOOLS:-"$SDK/build-tools/28.0.3"}
BUILD="$ROOT/build"

rm -rf "$BUILD"
mkdir -p "$BUILD/gen" "$BUILD/classes" "$BUILD/dex" "$BUILD/host-tests"

javac --release 8 -d "$BUILD/host-tests" \
  "$ROOT/src/com/beanhouse/sender/DiagnosticEndpointPlan.java" \
  "$ROOT/src/com/beanhouse/sender/DiagnosticFlushPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/FriendlyDeviceName.java" \
  "$ROOT/src/com/beanhouse/sender/Sha256Digest.java" \
  "$ROOT/src/com/beanhouse/sender/ReconnectBackoff.java" \
  "$ROOT/src/com/beanhouse/sender/HttpRoute.java" \
  "$ROOT/src/com/beanhouse/sender/InstallIdentity.java" \
  "$ROOT/src/com/beanhouse/sender/RemoteCapabilities.java" \
  "$ROOT/src/com/beanhouse/sender/AppCommands.java" \
  "$ROOT/src/com/beanhouse/sender/AppCommandTracker.java" \
  "$ROOT/src/com/beanhouse/sender/TelemetrySeqTracker.java" \
  "$ROOT/src/com/beanhouse/sender/NowPlayingInterpolator.java" \
  "$ROOT/src/com/beanhouse/sender/AppHelloGate.java" \
  "$ROOT/src/com/beanhouse/sender/AvControlArgs.java" \
  "$ROOT/src/com/beanhouse/sender/AutoSurfacePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/ScrubberMath.java" \
  "$ROOT/src/com/beanhouse/sender/SourceHashCache.java" \
  "$ROOT/src/com/beanhouse/sender/SourceCatalogCache.java" \
  "$ROOT/src/com/beanhouse/sender/SourceCatalogQuery.java" \
  "$ROOT/src/com/beanhouse/sender/SourceDisplayCache.java" \
  "$ROOT/src/com/beanhouse/sender/SourceDisplayPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/TransferPreflightGate.java" \
  "$ROOT/src/com/beanhouse/sender/CatalogQuery.java" \
  "$ROOT/src/com/beanhouse/sender/SourceImagePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/SourceRequestDiagnostics.java" \
  "$ROOT/src/com/beanhouse/sender/ServiceStartupPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/ForegroundPromotionRetryPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/ForegroundServiceTypePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/SignalEndpointList.java" \
  "$ROOT/src/com/beanhouse/sender/BatchQueuePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/BatchInputPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/BatchIntakePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/TransferPausePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/UriAccessPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/HttpListenerPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/HttpRequestFailurePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/HttpWorkerPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/UriGrantReferencePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/QueueRowUpdatePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/NotificationStatePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/NetworkRouteStatus.java" \
  "$ROOT/src/com/beanhouse/sender/SourceRoutePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/BackgroundQueueAnalysisPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/QueueThumbnailPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/PreparationState.java" \
  "$ROOT/src/com/beanhouse/sender/PreparationPersistencePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/PreparationRestartPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/PreparationCredential.java" \
  "$ROOT/src/com/beanhouse/sender/RetryHistoryPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/TransferRecoveryState.java" \
  "$ROOT/src/com/beanhouse/sender/MediaCompatibility.java" \
  "$ROOT/src/com/beanhouse/sender/MediaSnapshotPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/ServedRangeState.java" \
  "$ROOT/src/com/beanhouse/sender/SupportedMediaTypes.java" \
  "$ROOT/src/com/beanhouse/sender/StructuredLogPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/LogRedaction.java" \
  "$ROOT/src/com/beanhouse/sender/JsonField.java" \
  "$ROOT/src/com/beanhouse/sender/TvRemoteProtocol.java" \
  "$ROOT/src/com/beanhouse/sender/TvPairingPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/TvEndpoint.java" \
  "$ROOT/src/com/beanhouse/sender/WolClient.java" \
  "$ROOT/src/com/beanhouse/sender/TvAppLauncher.java" \
  "$ROOT/src/com/beanhouse/sender/TvAppCatalog.java" \
  "$ROOT/src/com/beanhouse/sender/TvCapabilities.java" \
  "$ROOT/src/com/beanhouse/sender/VolumeState.java" \
  "$ROOT/src/com/beanhouse/sender/PadRoutePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/PointerMath.java" \
  "$ROOT/src/com/beanhouse/sender/HeartbeatPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/TvRefreshPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/VolumeRailPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/PairingCardPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/HeroPillPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/IconAssets.java" \
  "$ROOT/src/com/beanhouse/sender/NowPlayingGatePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/ChannelWaitPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/ImeWaitPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/MicPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/ImeCuePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/QuickLaunchRailPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/ServerDiscoveryPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/SelfTestPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/MediaSessionPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/ShareRoutePolicy.java" \
  "$ROOT/src/com/beanhouse/sender/ClipboardSendPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/CastChipPolicy.java" \
  "$ROOT/src/com/beanhouse/sender/Rfc6455.java" \
  "$ROOT/tests/com/beanhouse/sender/DiagnosticEndpointPlanTest.java" \
  "$ROOT/tests/com/beanhouse/sender/DiagnosticFlushPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/FriendlyDeviceNameTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Sha256DigestTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ReconnectBackoffTest.java" \
  "$ROOT/tests/com/beanhouse/sender/HttpRouteTest.java" \
  "$ROOT/tests/com/beanhouse/sender/InstallIdentityTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SourceHashCacheTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SourceCatalogCacheTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SourceCatalogQueryTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SourceDisplayCacheTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SourceDisplayPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SourceDisplayCatalogSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/TransferPreflightGateTest.java" \
  "$ROOT/tests/com/beanhouse/sender/CatalogQueryTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SourceImagePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SourceImageCatalogSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SourceRequestDiagnosticsTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ServiceStartupPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ForegroundPromotionRetryPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ForegroundServiceTypePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SignalEndpointListTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ServiceStartupSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/BatchQueuePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/BatchInputPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/BatchIntakePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/TransferPausePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/UriAccessPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/HttpListenerPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/HttpRequestFailurePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/RetryHistoryPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Loop2RobustnessSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/UriGrantReferencePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/QueueRowUpdatePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/PreparationPersistencePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/PreparationRestartPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/PreparationCredentialTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Loop2MediumSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/BatchWorkflowSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/NotificationStatePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/NetworkRouteStatusTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SourceRoutePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/NetworkRoutingSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/NotificationControlsSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/BackgroundQueueAnalysisPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/BackgroundQueueAnalysisSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/QueueThumbnailPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/QueueThumbnailSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/PreparationStateTest.java" \
  "$ROOT/tests/com/beanhouse/sender/TransferRecoveryStateTest.java" \
  "$ROOT/tests/com/beanhouse/sender/MediaCompatibilityTest.java" \
  "$ROOT/tests/com/beanhouse/sender/MediaSnapshotPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ServedRangeStateTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SupportedMediaTypesTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Release064RobustnessSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Loop3AcceptanceSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle2Loop1ParitySourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle2Loop2RobustnessSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle2Loop3DiscrepancySourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle3Loop1ParitySourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle3Loop2RobustnessSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle3Loop3DiscrepancySourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle4Loop1ParitySourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle4Loop2RobustnessSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle4Loop3DiscrepancySourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle5Loop1ParitySourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle5Loop2RobustnessSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle5Loop3DiscrepancySourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle5Loop3DestructiveActionSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle6Loop1ParitySourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle6Loop2RobustnessSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Cycle6Loop3DiscrepancySourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/StructuredLogPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/LogRedactionTest.java" \
  "$ROOT/tests/com/beanhouse/sender/StructuredLoggingSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/AppCommandsTest.java" \
  "$ROOT/tests/com/beanhouse/sender/AppCommandTrackerTest.java" \
  "$ROOT/tests/com/beanhouse/sender/RemoteCommandTrackingSourceTest.java" \
  "$ROOT/tests/com/beanhouse/sender/TelemetrySeqTrackerTest.java" \
  "$ROOT/tests/com/beanhouse/sender/NowPlayingInterpolatorTest.java" \
  "$ROOT/tests/com/beanhouse/sender/AppHelloGateTest.java" \
  "$ROOT/tests/com/beanhouse/sender/TvRemoteProtocolTest.java" \
  "$ROOT/tests/com/beanhouse/sender/TvPairingPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/TvEndpointTest.java" \
  "$ROOT/tests/com/beanhouse/sender/WolClientTest.java" \
  "$ROOT/tests/com/beanhouse/sender/TvAppLauncherTest.java" \
  "$ROOT/tests/com/beanhouse/sender/TvAppCatalogTest.java" \
  "$ROOT/tests/com/beanhouse/sender/TvCapabilitiesTest.java" \
  "$ROOT/tests/com/beanhouse/sender/AvControlArgsTest.java" \
  "$ROOT/tests/com/beanhouse/sender/AutoSurfacePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ScrubberMathTest.java" \
  "$ROOT/tests/com/beanhouse/sender/PadRoutePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/PointerMathTest.java" \
  "$ROOT/tests/com/beanhouse/sender/HeartbeatPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/TvRefreshPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/VolumeRailPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/PairingCardPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/HeroPillPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/IconAssetsTest.java" \
  "$ROOT/tests/com/beanhouse/sender/NowPlayingGatePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ChannelWaitPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ImeWaitPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/MicPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ImeCuePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/QuickLaunchRailPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ServerDiscoveryPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/SelfTestPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/MediaSessionPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/ShareRoutePolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/CastChipPolicyTest.java" \
  "$ROOT/tests/com/beanhouse/sender/JsonLite.java" \
  "$ROOT/tests/com/beanhouse/sender/JsonFieldTest.java" \
  "$ROOT/tests/com/beanhouse/sender/Rfc6455Test.java" \
  "$ROOT/tests/com/beanhouse/sender/AppProtocolFixtureTest.java"
java -cp "$BUILD/host-tests" com.beanhouse.sender.DiagnosticEndpointPlanTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.DiagnosticFlushPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.FriendlyDeviceNameTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.Sha256DigestTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.Rfc6455Test
java -cp "$BUILD/host-tests" com.beanhouse.sender.ReconnectBackoffTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.HttpRouteTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.InstallIdentityTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.SourceHashCacheTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.SourceCatalogCacheTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.SourceCatalogQueryTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.SourceDisplayCacheTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.SourceDisplayPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.SourceDisplayCatalogSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.TransferPreflightGateTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.CatalogQueryTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.SourceImagePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.SourceImageCatalogSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.SourceRequestDiagnosticsTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.ServiceStartupPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.ForegroundPromotionRetryPolicyTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.ForegroundServiceTypePolicyTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.SignalEndpointListTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.ServiceStartupSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.BatchQueuePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.BatchInputPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.BatchIntakePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.TransferPausePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.UriAccessPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.HttpListenerPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.HttpRequestFailurePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.RetryHistoryPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.Loop2RobustnessSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.UriGrantReferencePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.QueueRowUpdatePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.PreparationPersistencePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.PreparationRestartPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.PreparationCredentialTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.Loop2MediumSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.BatchWorkflowSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.NotificationStatePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.NetworkRouteStatusTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.SourceRoutePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.NetworkRoutingSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.NotificationControlsSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.BackgroundQueueAnalysisPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.BackgroundQueueAnalysisSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.QueueThumbnailPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.QueueThumbnailSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.PreparationStateTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.TransferRecoveryStateTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.MediaCompatibilityTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.MediaSnapshotPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.ServedRangeStateTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.SupportedMediaTypesTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.Release064RobustnessSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Loop3AcceptanceSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle2Loop1ParitySourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle2Loop2RobustnessSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle2Loop3DiscrepancySourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle3Loop1ParitySourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle3Loop2RobustnessSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle3Loop3DiscrepancySourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle4Loop1ParitySourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle4Loop2RobustnessSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle4Loop3DiscrepancySourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle5Loop1ParitySourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle5Loop2RobustnessSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle5Loop3DiscrepancySourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle5Loop3DestructiveActionSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle6Loop1ParitySourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle6Loop2RobustnessSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.Cycle6Loop3DiscrepancySourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.StructuredLogPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.LogRedactionTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.StructuredLoggingSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.AppCommandsTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.AppCommandTrackerTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.RemoteCommandTrackingSourceTest "$ROOT"
java -cp "$BUILD/host-tests" com.beanhouse.sender.TelemetrySeqTrackerTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.NowPlayingInterpolatorTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.AppHelloGateTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.TvRemoteProtocolTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.JsonFieldTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.TvPairingPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.TvEndpointTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.WolClientTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.TvAppLauncherTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.TvAppCatalogTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.TvCapabilitiesTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.AvControlArgsTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.AutoSurfacePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.ScrubberMathTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.PadRoutePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.PointerMathTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.HeartbeatPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.TvRefreshPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.VolumeRailPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.PairingCardPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.HeroPillPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.IconAssetsTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.NowPlayingGatePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.ChannelWaitPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.ImeWaitPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.MicPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.ImeCuePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.QuickLaunchRailPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.ServerDiscoveryPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.SelfTestPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.MediaSessionPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.ShareRoutePolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.CastChipPolicyTest
java -cp "$BUILD/host-tests" com.beanhouse.sender.AppProtocolFixtureTest "$ROOT"

if [ "${BEANHOUSE_HOST_TESTS_ONLY:-${BEAMTV_HOST_TESTS_ONLY:-0}}" = "1" ]; then
  echo "Host tests passed"
  exit 0
fi

"$TOOLS/aapt" package -f -m -J "$BUILD/gen" -M "$ROOT/AndroidManifest.xml" -S "$ROOT/res" -I "$PLATFORM"
javac -source 8 -target 8 -bootclasspath "$PLATFORM" -d "$BUILD/classes" \
  "$BUILD/gen/com/beanhouse/sender/R.java" "$ROOT/src/com/beanhouse/sender/"*.java
"$TOOLS/dx" --dex --output="$BUILD/dex/classes.dex" "$BUILD/classes"
"$TOOLS/aapt" package -f -M "$ROOT/AndroidManifest.xml" -S "$ROOT/res" -I "$PLATFORM" -F "$BUILD/BeanHouseSender-unsigned.apk"
(cd "$BUILD/dex" && "$TOOLS/aapt" add "$BUILD/BeanHouseSender-unsigned.apk" classes.dex)
"$TOOLS/zipalign" -f 4 "$BUILD/BeanHouseSender-unsigned.apk" "$BUILD/BeanHouseSender-aligned.apk"

DEBUG_KEYSTORE=${BEANHOUSE_DEBUG_KEYSTORE:-${BEAMTV_DEBUG_KEYSTORE:-"$HOME/.android/debug.keystore"}}
mkdir -p "$(dirname "$DEBUG_KEYSTORE")"
if [ ! -f "$DEBUG_KEYSTORE" ]; then
  keytool -genkeypair -keystore "$DEBUG_KEYSTORE" -storepass android -keypass android \
    -alias androiddebugkey -dname "CN=Android Debug,O=BeanHouse,C=US" -keyalg RSA -keysize 2048 -validity 10000
fi
"$TOOLS/apksigner" sign --ks "$DEBUG_KEYSTORE" --ks-pass pass:android \
  --key-pass pass:android --out "$BUILD/BeanHouseSender.apk" "$BUILD/BeanHouseSender-aligned.apk"
"$TOOLS/apksigner" verify --verbose "$BUILD/BeanHouseSender.apk"
echo "$BUILD/BeanHouseSender.apk"
