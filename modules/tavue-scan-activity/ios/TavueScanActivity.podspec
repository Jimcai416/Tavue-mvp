Pod::Spec.new do |s|
  s.name = 'TavueScanActivity'
  s.version = '1.0.0'
  s.summary = 'Live menu scan status'
  s.author = 'Tavue Labs'
  s.homepage = 'https://tavuelabs.com'
  s.license = 'UNLICENSED'
  s.platform = :ios, '16.4'
  s.source = { :git => '' }
  s.static_framework = true
  s.source_files = '**/*.swift'
  s.frameworks = 'ActivityKit'
  s.dependency 'ExpoModulesCore'
end
