Pod::Spec.new do |s|
  s.name = 'TavueGoogleAuth'
  s.version = '1.0.0'
  s.summary = 'Native Google sign-in bridge for Tavue'
  s.description = s.summary
  s.author = 'Tavue Labs'
  s.homepage = 'https://tavuelabs.com'
  s.license = 'UNLICENSED'
  s.platform = :ios, '16.4'
  s.source = { :git => '' }
  s.static_framework = true
  s.source_files = '**/*.{h,m,mm,swift}'
  s.dependency 'ExpoModulesCore'
  s.dependency 'GoogleSignIn', '10.1.0'
end
