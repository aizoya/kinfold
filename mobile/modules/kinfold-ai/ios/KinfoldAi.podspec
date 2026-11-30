Pod::Spec.new do |s|
  s.name           = 'KinfoldAi'
  s.version        = '0.1.0'
  s.summary        = 'Kinfold on-device reading: Apple Vision OCR and Apple Foundation Models'
  s.author         = 'AIZOYA'
  s.homepage       = 'https://kinfold.aizoya.com'
  s.license        = 'Apache-2.0'
  s.platforms      = { :ios => '17.0' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks      = 'Vision'
  s.weak_frameworks = 'FoundationModels' # iOS 26+; older iOS falls back to the consented cloud path
  s.source_files   = '**/*.{h,m,swift}'
end
