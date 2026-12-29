require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

File.write(File.join(__dir__, "ios/RNOtel/PackageVersion.swift"),
           "let packageVersion = \"#{package["version"]}\"\n")

opentelemetry_swift = 'https://github.com/open-telemetry/opentelemetry-swift'

package_reference = Xcodeproj::Project::Object::XCRemoteSwiftPackageReference
package_reference.class_eval { attribute :traits, Array } unless package_reference.method_defined?(:traits)
SPM.singleton_class.prepend(Module.new do
  define_method(:apply_on_post_install) do |installer|
    super(installer)
    installer.pods_project.root_object.package_references
             .select { |package| package.is_a?(package_reference) && package.repositoryURL == opentelemetry_swift }
             .each { |package| package.traits = ['CrashReporting'] }
  end
end)

Pod::Spec.new do |s|
  s.name         = "ReactNativeOpenTelemetryCore"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]

  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/callstack/react-native-open-telemetry.git", :tag => "#{s.version}" }
  s.swift_version = "5.0"

  s.source_files = ["ios/Core/**/*.swift", "ios/Instrumentation/**/*.swift", "ios/RNOtel/**/*.swift"]

  s.pod_target_xcconfig = {
    'OTHER_SWIFT_FLAGS' => '$(inherited) -package-name ReactNativeOpenTelemetry',
  }.merge(ENV['OTEL_TEST_MODE'] == '1' ? { 'SWIFT_ACTIVE_COMPILATION_CONDITIONS' => '$(inherited) OTEL_TEST_MODE' } : {})

  spm_dependency(s,
    url: opentelemetry_swift,
    requirement: { kind: 'revision', revision: 'e9d1d6a906482788fd88bc7c8ea744b9f6c69812' },
    products: ['Crash', 'OpenTelemetryProtocolExporterHTTP', 'OpenTelemetrySdk', 'MincoreLaunchInstrumentation', 'PersistenceExporter', 'ResourceExtension', 'Sessions', 'URLSessionInstrumentation'])
end
