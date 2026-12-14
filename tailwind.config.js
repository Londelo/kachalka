/** @type {import('tailwindcss').Config} */
const path = require('path')

module.exports = {
  content: [
    path.join(process.cwd(), './src/**/*.{js,ts,jsx,tsx,mdx}'),
  ],
  theme: {
    extend: {
      colors: {
        background: '#fbfbe2',
        primary: '#a20000',
        'primary-container': '#d00000',
        'on-primary': '#ffffff',
        'on-primary-container': '#ffded9',
        surface: '#fbfbe2',
        'surface-container-low': '#f5f5dc',
        'surface-container': '#efefd7',
        'surface-container-high': '#eaead1',
        'surface-container-highest': '#e4e4cc',
        'surface-variant': '#e4e4cc',
        'on-surface': '#1b1d0e',
        'on-surface-variant': '#5e3f3a',
        secondary: '#5f5e5e',
        'tertiary-fixed': '#e3e2e2',
        error: '#ba1a1a',
        'error-container': '#ffdad6',
      },
      spacing: {
        xs: '4px',
        unit: '4px',
        sm: '8px',
        md: '16px',
        lg: '24px',
        xl: '32px',
        'stack-heavy': '48px',
      },
      fontFamily: {
        'headline-xl': ['Epilogue', 'sans-serif'],
        'headline-lg': ['Epilogue', 'sans-serif'],
        'headline-md': ['Epilogue', 'sans-serif'],
        'label-bold': ['Space Grotesk', 'sans-serif'],
        'label-mono': ['Space Grotesk', 'sans-serif'],
        'body-lg': ['Inter', 'sans-serif'],
        'body-md': ['Inter', 'sans-serif'],
      },
      fontSize: {
        'headline-xl': [
          '48px',
          { lineHeight: '1.0', letterSpacing: '-0.04em', fontWeight: '900' },
        ],
        'label-bold': [
          '14px',
          { lineHeight: '1.0', letterSpacing: '0.05em', fontWeight: '700' },
        ],
        'headline-md': ['24px', { lineHeight: '1.2', fontWeight: '800' }],
        'body-lg': ['18px', { lineHeight: '1.5', fontWeight: '500' }],
        'headline-lg': [
          '32px',
          { lineHeight: '1.1', letterSpacing: '-0.02em', fontWeight: '800' },
        ],
        'label-mono': ['12px', { lineHeight: '1.0', fontWeight: '500' }],
        'body-md': ['16px', { lineHeight: '1.5', fontWeight: '400' }],
      },
      borderRadius: {
        DEFAULT: '0px',
        lg: '0px',
        xl: '0px',
        full: '0px',
      },
    },
  },
  plugins: [],
}
