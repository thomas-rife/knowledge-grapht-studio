import logo from '@/assets/logo_without_app_name.png';

export function StudioLogo({ size = 36 }: { size?: number }) {
  return <img className="studio-logo" src={logo.src} alt="" width={Math.round(size * logo.width / logo.height)} height={size}/>;
}
